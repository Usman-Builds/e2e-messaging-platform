import { ReactNode } from "react";

type Props = {
  icon: ReactNode;
  title: string;
  description?: string;
  right?: ReactNode;
};

export default function SettingItem({ icon, title, description, right }: Props) {
  return (
    <div className="flex items-center gap-5 px-6 py-3">
      <div className="text-muted">{icon}</div>
      <div className="min-w-0 flex-1">
        <p>{title}</p>
        {description && <p className="text-sm text-muted">{description}</p>}
      </div>
      {right}
    </div>
  );
}
