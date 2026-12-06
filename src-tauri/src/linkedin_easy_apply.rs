//! B641: the candidate's confirmed answers in the LinkedIn Easy Apply form,
//! in the candidate's own LinkedIn window of the app. One fixed script compiled
//! into the app; the answers enter it only as a JSON literal. It opens the form,
//! fills empty fields and goes to the next step, and stops at «Submit
//! application»: the candidate presses it. Answer values never reach diagnostics.

use crate::connector_session::{
    append_connector_diagnostic, eval_json, is_allowed_session_url, is_transient_eval_error,
    open_session_window, pace_linkedin_navigation, read_fresh_session_page, session_window_label,
    show_session_window, SessionWindowRequest,
};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const SCRIPT: &str = include_str!("linkedin_easy_apply.js");
const ACT_MARK: &str = "__OQ_EASY_APPLY__";
const KEYS: [&str; 9] = [
    "name", "email", "phone", "city", "years", "right", "visa", "salary", "start",
];
const MAX_FIELDS: usize = 60;
const MAX_ANSWERS: usize = 80;
const MAX_TEXT_CHARS: usize = 500;
const MAX_VALUE_CHARS: usize = 4_000;
const MAX_JOB_ID_DIGITS: usize = 20;
/// The whole form, every step, including LinkedIn's own pauses.
const RUN_WAIT: Duration = Duration::from_secs(90);
const POLL: Duration = Duration::from_millis(700);
/// A person does not press «Next» the instant a step draws.
const STEP_PAUSE: Duration = Duration::from_millis(1_500);
const MAX_STEPS: usize = 12;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EasyApplyField {
    pub key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub skill: Option<String>,
    pub value: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EasyApplyAnswer {
    pub text: String,
    pub value: String,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct EasyApplyRequest {
    pub job_id: String,
    pub fields: Vec<EasyApplyField>,
    pub answers: Vec<EasyApplyAnswer>,
    /// The candidate pressed «Отправить в LinkedIn»: the script presses «Submit application».
    #[serde(default)]
    pub submit: bool,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EasyApplyReport {
    /// `ready` (stopped at «Submit application»), `sent` (only on the candidate's
    /// confirmation), `needs_candidate` or `failed`.
    pub outcome: String,
    pub failure_code: Option<String>,
    /// Required fields the candidate still fills on the current step.
    pub missing: u32,
}

impl EasyApplyReport {
    fn failed(code: &str) -> Self {
        Self {
            outcome: "failed".into(),
            failure_code: Some(code.into()),
            missing: 0,
        }
    }
}

fn bounded(text: &str, limit: usize) -> bool {
    !text.trim().is_empty() && text.chars().count() <= limit
}

pub fn validate_request(request: &EasyApplyRequest) -> Result<(), String> {
    let id = &request.job_id;
    if id.is_empty() || id.len() > MAX_JOB_ID_DIGITS || !id.bytes().all(|b| b.is_ascii_digit()) {
        return Err("invalid_job".into());
    }
    let fields_ok = request.fields.len() <= MAX_FIELDS
        && request.fields.iter().all(|field| {
            KEYS.contains(&field.key.as_str())
                && bounded(&field.value, MAX_VALUE_CHARS)
                && (field.key == "years") == field.skill.is_some()
                && field
                    .skill
                    .as_deref()
                    .is_none_or(|skill| bounded(skill, MAX_TEXT_CHARS))
        });
    let answers_ok = request.answers.len() <= MAX_ANSWERS
        && request.answers.iter().all(|answer| {
            bounded(&answer.text, MAX_TEXT_CHARS) && bounded(&answer.value, MAX_VALUE_CHARS)
        });
    if fields_ok && answers_ok {
        Ok(())
    } else {
        Err("invalid_answers".into())
    }
}

pub fn job_url(job_id: &str) -> String {
    format!("https://www.linkedin.com/jobs/view/{job_id}/")
}

pub fn step_script(request: &EasyApplyRequest) -> String {
    let act = serde_json::json!({
        "fields": request.fields,
        "answers": request.answers,
        "submit": request.submit,
    });
    SCRIPT.replacen(ACT_MARK, &act.to_string(), 1)
}

/// The window is shared: answers go only into the vacancy they were prepared for.
fn is_job_page(url: &str, job_id: &str) -> bool {
    if !is_allowed_session_url("linkedin", url) {
        return false;
    }
    let Ok(url) = tauri::Url::parse(url) else {
        return false;
    };
    if url
        .query_pairs()
        .any(|(key, value)| key == "currentJobId" && value == job_id)
    {
        return true;
    }
    url.path()
        .strip_prefix("/jobs/view/")
        .map(|rest| rest.trim_end_matches('/'))
        .and_then(|slug| slug.rsplit('-').next())
        .is_some_and(|id| id == job_id)
}

#[derive(Deserialize)]
struct StepAnswer {
    code: String,
    #[serde(default)]
    missing: u32,
}

/// Where a step of the script leaves the run.
#[derive(Debug, PartialEq, Eq)]
enum Step {
    Again,
    Advanced,
    Done(EasyApplyReport),
}

fn sent() -> EasyApplyReport {
    EasyApplyReport {
        outcome: "sent".into(),
        failure_code: None,
        missing: 0,
    }
}

fn step_of(raw: &str, submit: bool) -> Step {
    let Ok(answer) = serde_json::from_str::<StepAnswer>(raw) else {
        return Step::Done(EasyApplyReport::failed("step_shape"));
    };
    match answer.code.as_str() {
        // `off_page`: the new window has not received the vacancy yet.
        "waiting" | "off_page" => Step::Again,
        "opening" | "next" => Step::Advanced,
        "submitting" if submit => Step::Advanced,
        "already_sent" | "already_applied" if submit => Step::Done(sent()),
        "ready" => Step::Done(EasyApplyReport {
            outcome: "ready".into(),
            failure_code: None,
            missing: 0,
        }),
        "needs_candidate" => Step::Done(EasyApplyReport {
            outcome: "needs_candidate".into(),
            failure_code: None,
            missing: answer.missing,
        }),
        code => Step::Done(EasyApplyReport::failed(code)),
    }
}

static RUNNING: AtomicBool = AtomicBool::new(false);

struct Guard;

impl Guard {
    fn take() -> Option<Self> {
        RUNNING
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Guard)
    }
}

impl Drop for Guard {
    fn drop(&mut self) {
        RUNNING.store(false, Ordering::SeqCst);
    }
}

async fn drive(
    window: &tauri::Webview,
    job_id: &str,
    script: &str,
    submit: bool,
) -> EasyApplyReport {
    let deadline = tokio::time::Instant::now() + RUN_WAIT;
    let mut steps = 0;
    loop {
        let on_job = window
            .url()
            .is_ok_and(|url| is_job_page(url.as_str(), job_id));
        if !on_job {
            return EasyApplyReport::failed("target_redirect_rejected");
        }
        let step = match eval_json(window, script).await {
            Ok(raw) => step_of(&raw, submit),
            Err(error) if is_transient_eval_error(&error) => Step::Again,
            Err(_) => Step::Done(EasyApplyReport::failed("script_error")),
        };
        match step {
            Step::Done(report) => return report,
            Step::Advanced => {
                steps += 1;
                if steps > MAX_STEPS {
                    return EasyApplyReport::failed("too_many_steps");
                }
                tokio::time::sleep(STEP_PAUSE).await;
            }
            Step::Again => tokio::time::sleep(POLL).await,
        }
        if tokio::time::Instant::now() >= deadline {
            return EasyApplyReport::failed(if steps == 0 {
                "no_easy_apply"
            } else {
                "form_timeout"
            });
        }
    }
}

/// Opens the vacancy in the candidate's LinkedIn window on screen and fills the form.
pub async fn run_easy_apply(
    app: &AppHandle,
    request: EasyApplyRequest,
) -> Result<EasyApplyReport, String> {
    validate_request(&request)?;
    let Some(_running) = Guard::take() else {
        return Ok(EasyApplyReport::failed("apply_running"));
    };
    let label = session_window_label("linkedin").ok_or("unsupported_platform")?;
    let page = SessionWindowRequest {
        platform: "linkedin".into(),
        url: job_url(&request.job_id),
        layout: None,
        session_key: None,
        background: false,
    };
    // B841: after a restart there is no LinkedIn window. It opens here, under the guard,
    // so a second press cannot move it while answers are being filled.
    if app.get_webview(label).is_none() {
        tokio::time::sleep(pace_linkedin_navigation(app)).await;
        if !open_session_window(app, &page, None).await.opened {
            return Ok(EasyApplyReport::failed("session_window_not_opened"));
        }
    } else {
        show_session_window(app, "linkedin");
    }
    read_fresh_session_page(app, &page).await?;
    let window = app.get_webview(label).ok_or("session_window_missing")?;
    let script = step_script(&request);
    let report = drive(&window, &request.job_id, &script, request.submit).await;
    let detail = report.failure_code.as_deref().unwrap_or(&report.outcome);
    let _ = append_connector_diagnostic(app, "linkedin-easy-apply", "result", Some(detail));
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(job: &str) -> EasyApplyRequest {
        EasyApplyRequest {
            job_id: job.into(),
            fields: vec![
                EasyApplyField {
                    key: "phone".into(),
                    skill: None,
                    value: "+7 965".into(),
                },
                EasyApplyField {
                    key: "years".into(),
                    skill: Some("Linux".into()),
                    value: "2".into(),
                },
            ],
            answers: vec![EasyApplyAnswer {
                text: "Why?".into(),
                value: "Because".into(),
            }],
            submit: false,
        }
    }

    #[test]
    fn only_the_requested_vacancy_may_be_filled() {
        for url in [
            "https://www.linkedin.com/jobs/view/4487604103/",
            "https://www.linkedin.com/jobs/view/4487604103?refId=a",
            "https://www.linkedin.com/jobs/view/director-of-operations-4487604103/",
            "https://www.linkedin.com/jobs/search/?currentJobId=4487604103",
        ] {
            assert!(is_job_page(url, "4487604103"), "{url}");
        }
        for url in [
            "https://www.linkedin.com/jobs/view/4487891415/",
            "https://www.linkedin.com/jobs/view/14487604103/",
            "https://www.linkedin.com/jobs/search/?currentJobId=44876041030",
            "https://www.linkedin.com/feed/",
            "https://example.com/jobs/view/4487604103/",
            "about:blank",
        ] {
            assert!(!is_job_page(url, "4487604103"), "{url}");
        }
    }

    #[test]
    fn a_page_that_has_not_arrived_is_waited_for() {
        assert_eq!(step_of(r#"{"code":"off_page"}"#, false), Step::Again);
    }

    #[test]
    fn accepts_only_a_numeric_job_and_bounded_known_answers() {
        assert!(validate_request(&request("4487891415")).is_ok());
        for job in ["", "12a", "../1", &"1".repeat(21)] {
            assert!(validate_request(&request(job)).is_err(), "{job}");
        }
        let mut odd = request("1");
        odd.fields[0].key = "password".into();
        assert!(validate_request(&odd).is_err());
        let mut skill_less = request("1");
        skill_less.fields[1].skill = None;
        assert!(validate_request(&skill_less).is_err());
        let mut long = request("1");
        long.answers[0].value = "я".repeat(MAX_VALUE_CHARS + 1);
        assert!(validate_request(&long).is_err());
    }

    #[test]
    fn the_answers_enter_the_script_as_one_json_literal() {
        assert_eq!(SCRIPT.matches(ACT_MARK).count(), 1);
        let mut tricky = request("1");
        tricky.answers[0].value = "\"};alert(1)//__OQ_EASY_APPLY__".into();
        let script = step_script(&tricky);
        assert!(script.contains(r#"\"};alert(1)//__OQ_EASY_APPLY__"#));
        for call in [
            "fetch(",
            "XMLHttpRequest",
            "requestSubmit",
            ".submit(",
            "location.assign",
        ] {
            assert!(!SCRIPT.contains(call), "{call}");
        }
    }

    #[test]
    fn stops_at_submit_and_never_reports_sent() {
        assert_eq!(step_of(r#"{"code":"waiting"}"#, false), Step::Again);
        assert_eq!(step_of(r#"{"code":"next"}"#, false), Step::Advanced);
        let Step::Done(ready) = step_of(r#"{"code":"ready"}"#, false) else {
            panic!("ready ends the run");
        };
        assert_eq!(ready.outcome, "ready");
        let Step::Done(left) = step_of(r#"{"code":"needs_candidate","missing":2}"#, false) else {
            panic!("needs_candidate ends the run");
        };
        assert_eq!(
            (left.outcome.as_str(), left.missing),
            ("needs_candidate", 2)
        );
        let Step::Done(odd) = step_of("null", false) else {
            panic!("bad shape ends the run");
        };
        assert_eq!(odd.failure_code.as_deref(), Some("step_shape"));
    }

    #[test]
    fn reports_sent_only_when_the_candidate_confirmed() {
        assert_eq!(step_of(r#"{"code":"submitting"}"#, true), Step::Advanced);
        assert_eq!(
            step_of(r#"{"code":"already_sent"}"#, true),
            Step::Done(sent())
        );
        let Step::Done(unasked) = step_of(r#"{"code":"submitting"}"#, false) else {
            panic!("an unasked submit ends the run");
        };
        assert_eq!(unasked.outcome, "failed");
        assert!(step_script(&EasyApplyRequest {
            submit: true,
            ..request("1")
        })
        .contains(r#""submit":true"#));
    }

    #[test]
    fn opens_the_job_on_linkedin_only() {
        assert!(is_allowed_session_url("linkedin", &job_url("4487891415")));
    }
}
