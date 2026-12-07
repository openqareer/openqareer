import { Icon, ResultLine, useIsMobile } from '../kit';

/** «Письмо одобрено»; на 390 — с пояснением, что уйдёт именно этот текст (g06z). */
export function LetterApproved() {
  const mobile = useIsMobile();
  if (!mobile) return <ResultLine text="Письмо одобрено" />;
  return (
    <p className="ap-entry" role="status">
      <b>
        <Icon name="check" />
        Письмо одобрено
      </b>
      Уйдёт в этом виде
    </p>
  );
}
