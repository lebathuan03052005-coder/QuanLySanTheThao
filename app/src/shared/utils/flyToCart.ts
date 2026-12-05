/**
 * Hiệu ứng "bay vào giỏ hàng": tạo một chip nhỏ tại nút bấm rồi bay tới icon giỏ
 * trên thanh điều hướng, kết thúc bằng một nhịp nhấn (pulse) ở giỏ hàng.
 * Giỏ hàng cần có thuộc tính data-cart-target (xem PlayerNavbar).
 */
export function flyToCart(source?: HTMLElement | null) {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
    pulseCartTarget();
    return;
  }

  const target = document.querySelector<HTMLElement>('[data-cart-target]');
  if (!source || !target) return;

  const from = source.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  if (!from.width || !to.width) return;

  const CHIP = 40;
  const startX = from.left + from.width / 2 - CHIP / 2;
  const startY = from.top + from.height / 2 - CHIP / 2;
  const endX = to.left + to.width / 2 - CHIP / 2;
  const endY = to.top + to.height / 2 - CHIP / 2;

  const chip = document.createElement('div');
  chip.setAttribute('aria-hidden', 'true');
  chip.style.cssText = [
    'position:fixed',
    `left:${startX}px`,
    `top:${startY}px`,
    `width:${CHIP}px`,
    `height:${CHIP}px`,
    'border-radius:9999px',
    'display:flex',
    'align-items:center',
    'justify-content:center',
    'background:#1d63ed',
    'color:#fff',
    'box-shadow:0 10px 24px rgba(29,99,237,.45)',
    'z-index:9999',
    'pointer-events:none',
  ].join(';');
  chip.innerHTML =
    '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<circle cx="9" cy="20" r="1.4"/><circle cx="18" cy="20" r="1.4"/>' +
    '<path d="M2 3h3l2.6 12.4a2 2 0 0 0 2 1.6h8.8a2 2 0 0 0 2-1.6L22 7H6"/>' +
    '</svg>';
  document.body.appendChild(chip);

  const dx = endX - startX;
  const dy = endY - startY;

  const animation = chip.animate(
    [
      { transform: 'translate(0, 0) scale(1)', opacity: 1, offset: 0 },
      { transform: `translate(${dx * 0.45}px, ${dy * 0.45 - 90}px) scale(0.9)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.35)`, opacity: 0.2, offset: 1 },
    ],
    { duration: 750, easing: 'cubic-bezier(.32,.72,.35,1)', fill: 'forwards' }
  );

  animation.onfinish = () => {
    chip.remove();
    pulseCartTarget();
  };
  // Dọn chip nếu tab bị ẩn giữa animation
  window.setTimeout(() => chip.remove(), 1500);
}

/** Nhịp nhấn nhẹ ở icon giỏ hàng khi món đồ vừa bay tới. */
export function pulseCartTarget() {
  const target = document.querySelector<HTMLElement>('[data-cart-target]');
  if (!target) return;
  target.animate(
    [
      { transform: 'scale(1)' },
      { transform: 'scale(1.18)', offset: 0.4 },
      { transform: 'scale(0.96)', offset: 0.7 },
      { transform: 'scale(1)' },
    ],
    { duration: 420, easing: 'ease-out' }
  );
}
