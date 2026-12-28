import { clearNotice, notice } from "../notice";
import { useStore } from "../store";

export function NoticeBar() {
  const current = useStore(notice);
  return (
    <div className="notice" data-open={current ? true : undefined}>
      <p role="status">{current?.message}</p>
      {current && <button type="button" onClick={clearNotice}>Dismiss</button>}
    </div>
  );
}
