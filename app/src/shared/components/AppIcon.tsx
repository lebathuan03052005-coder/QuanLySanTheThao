import type { LucideIcon } from 'lucide-react';

type AppIconProps = {
  icon: LucideIcon;
  className?: string;
};

/**
 * Icon dùng trong câu chữ: kích thước bám theo font-size hiện tại (1em) và
 * canh theo đường chân chữ để không làm xô lệch dòng văn bản.
 */
export default function AppIcon({ icon: Icon, className = '' }: AppIconProps) {
  return (
    <Icon
      aria-hidden="true"
      strokeWidth={2}
      className={`inline-block h-[1em] w-[1em] shrink-0 align-[-0.125em] ${className}`}
    />
  );
}
