import ConfirmDialog from './ConfirmDialog';
import { resolveConfirm, useConfirmStore } from '../lib/confirmRequest';

/**
 * Host duy nhất cho hộp thoại xác nhận toàn ứng dụng.
 * Được gắn ở App để mọi request ghi dữ liệu đều hỏi lại người dùng.
 */
export default function GlobalConfirmHost() {
  const request = useConfirmStore((state) => state.current);

  if (!request) return null;

  return (
    <ConfirmDialog
      isOpen
      title={request.title}
      description={request.description}
      detail={
        request.detail && request.detail.length > 0
          ? request.detail.map((row) => (
              <div key={row.label} className="flex justify-between gap-2">
                <span>{row.label}:</span>
                <strong className="text-right text-slate-900">{row.value}</strong>
              </div>
            ))
          : undefined
      }
      confirmLabel={request.confirmLabel ?? 'Xác nhận'}
      cancelLabel={request.cancelLabel ?? 'Quay lại'}
      tone={request.tone ?? 'primary'}
      onCancel={() => resolveConfirm(false)}
      onConfirm={() => resolveConfirm(true)}
    />
  );
}
