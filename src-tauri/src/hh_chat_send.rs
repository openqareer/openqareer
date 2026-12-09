//! B795: sends one reply the candidate wrote to an employer, in the candidate's own
//! hh.ru session window and only for a request the server handed out after the
//! candidate pressed «Отправить». The window stays on the response list: a chat page
//! is never opened. Chat id, key and text are validated here and enter the fixed
//! page script only as JSON literals. A run never repeats a request on its own.

use crate::connector_session::{
    append_connector_diagnostic, eval_json, is_allowed_session_url, is_session_window_on_screen,
    is_transient_eval_error, read_fresh_session_page, session_window_label, SessionWindowRequest,
    HH_SIGNED_IN_SELECTOR,
};
use crate::hh_apply::{is_early_signed_out, RunningGuard};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const LIST_URL: &str = "https://hh.ru/applicant/negotiations";
const PAGE_SCRIPT: &str = include_str!("hh_chat_send_page.js");
const REQUEST_PLACEHOLDER: &str = "__REQUEST__";
const MAY_START_PLACEHOLDER: &str = "__MAY_START__";
const SIGNED_IN_PLACEHOLDER: &str = "__SIGNED_IN_SELECTOR__";
const CHAT_ID_MAX: usize = 18;
const KEY_LENGTH: usize = 36;
const TEXT_MAX_CHARS: usize = 4_000;
const STEP_POLL: Duration = Duration::from_millis(500);
const SEND_WAIT: Duration = Duration::from_secs(20);

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct HhChatSendRequest {
    pub chat_id: String,
    pub idempotency_key: String,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
pub struct HhChatSendReport {
    /// `sent`, `refused`, `captcha`, `logged_out`, `foreign_page`, `unknown`, `error`,
    /// or `busy` (the window is taken; nothing was done).
    pub outcome: String,
}

impl HhChatSendReport {
    fn of(outcome: &str) -> Self {
        Self {
            outcome: outcome.to_string(),
        }
    }
}

pub fn validate_request(request: &HhChatSendRequest) -> Result<(), String> {
    let id = &request.chat_id;
    if id.is_empty() || id.len() > CHAT_ID_MAX || !id.chars().all(|c| c.is_ascii_digit()) {
        return Err("chat_id_invalid".into());
    }
    let key = &request.idempotency_key;
    if key.len() != KEY_LENGTH || !key.chars().all(|c| c.is_ascii_hexdigit() || c == '-') {
        return Err("key_invalid".into());
    }
    let length = request.text.chars().count();
    if request.text.trim().is_empty() || length > TEXT_MAX_CHARS {
        return Err("text_invalid".into());
    }
    Ok(())
}

fn page_script(request: &HhChatSendRequest, may_start: bool) -> Result<String, String> {
    let body = serde_json::to_string(request).map_err(|_| "request_encode".to_string())?;
    let selector =
        serde_json::to_string(HH_SIGNED_IN_SELECTOR).map_err(|_| "selector_encode".to_string())?;
    // The request goes last: the candidate's text must not be able to hold a placeholder.
    Ok(PAGE_SCRIPT
        .replacen(
            MAY_START_PLACEHOLDER,
            if may_start { "true" } else { "false" },
            1,
        )
        .replacen(SIGNED_IN_PLACEHOLDER, &selector, 1)
        .replacen(REQUEST_PLACEHOLDER, &body, 1))
}

pub fn report_for(code: &str) -> HhChatSendReport {
    match code {
        "sent" | "refused" | "captcha" | "logged_out" | "foreign_page" | "unknown" => {
            HhChatSendReport::of(code)
        }
        _ => HhChatSendReport::of("error"),
    }
}

#[derive(Deserialize)]
struct StepResult {
    code: String,
}

/// Polls the page until the request settles. Once it is on its way, the page is only asked.
async fn wait_for_answer(window: &tauri::Webview, start: &str, ask: &str) -> String {
    let started = tokio::time::Instant::now();
    let mut script = start;
    loop {
        match eval_json(window, script).await {
            Ok(raw) => match serde_json::from_str::<StepResult>(&raw) {
                Ok(result) if is_early_signed_out(&result.code, started.elapsed()) => {}
                Ok(result) if result.code != "waiting" => return result.code,
                Ok(_) => script = ask,
                Err(_) => return "unknown".into(),
            },
            Err(error) if is_transient_eval_error(&error) => {}
            Err(_) => return "error".into(),
        }
        if started.elapsed() >= SEND_WAIT {
            return "unknown".into();
        }
        tokio::time::sleep(STEP_POLL).await;
    }
}

/// The window is shared with the response flow and with a person signing in.
pub fn is_window_free(app: &AppHandle) -> bool {
    RunningGuard::take().is_some() && !is_session_window_on_screen(app, "hh")
}

pub async fn run_hh_chat_send(
    app: &AppHandle,
    request: HhChatSendRequest,
) -> Result<HhChatSendReport, String> {
    validate_request(&request)?;
    // The window is shared with the response flow and with a person signing in.
    let Some(_running) = RunningGuard::take() else {
        return Ok(HhChatSendReport::of("busy"));
    };
    if is_session_window_on_screen(app, "hh") {
        return Ok(HhChatSendReport::of("busy"));
    }
    let label = session_window_label("hh").ok_or("unsupported_platform")?;
    let page = SessionWindowRequest {
        platform: "hh".into(),
        url: LIST_URL.into(),
        layout: None,
        session_key: None,
        background: true,
    };
    // A new load: an earlier attempt under the same key left no flag behind.
    read_fresh_session_page(app, &page).await?;
    let window = app.get_webview(label).ok_or("session_window_missing")?;
    let on_hh = window
        .url()
        .is_ok_and(|url| is_allowed_session_url("hh", url.as_str()));
    if !on_hh {
        return Ok(HhChatSendReport::of("foreign_page"));
    }
    let (start, ask) = (page_script(&request, true)?, page_script(&request, false)?);
    let code = wait_for_answer(&window, &start, &ask).await;
    if code != "sent" {
        let _ = append_connector_diagnostic(app, "hh-chat-send", "failed", Some(&code));
    }
    Ok(report_for(&code))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn request(chat_id: &str, text: &str) -> HhChatSendRequest {
        HhChatSendRequest {
            chat_id: chat_id.into(),
            idempotency_key: "6f1b0c9e-2a61-4a3e-9d1b-0f5c3b7a2e10".into(),
            text: text.into(),
        }
    }

    #[test]
    fn accepts_only_a_numeric_chat_a_uuid_and_a_bounded_text() {
        assert!(validate_request(&request("5100000001", "Здравствуйте")).is_ok());
        for chat_id in ["", "12a", "../1", "1?x=1"] {
            assert!(
                validate_request(&request(chat_id, "ok")).is_err(),
                "{chat_id}"
            );
        }
        assert!(validate_request(&request("1", "  ")).is_err());
        assert!(validate_request(&request("1", &"я".repeat(TEXT_MAX_CHARS + 1))).is_err());
        let mut bad_key = request("1", "ok");
        bad_key.idempotency_key = "x\"".into();
        assert!(validate_request(&bad_key).is_err());
    }

    #[test]
    fn the_candidate_text_enters_the_script_only_as_a_literal() {
        let text = "\"; alert(1) __SIGNED_IN_SELECTOR__ __MAY_START__";
        let script = page_script(&request("1", text), false).expect("script");
        assert!(script.contains(r#""text":"\"; alert(1) __SIGNED_IN_SELECTOR__ __MAY_START__""#));
        assert!(script.contains("if (!false) return"));
        assert!(script.contains("mainmenu_applicantProfile"));
    }

    #[test]
    fn maps_page_answers_to_outcomes() {
        for known in ["sent", "refused", "captcha", "logged_out", "unknown"] {
            assert_eq!(report_for(known), HhChatSendReport::of(known));
        }
        assert_eq!(report_for("waiting"), HhChatSendReport::of("error"));
    }
}
