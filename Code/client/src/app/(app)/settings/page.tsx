import NotificationSettings from "@/src/components/settings/ui/NotificationSettings";
import SecuritySettings from "@/src/components/settings/ui/SecuritySettings";

export default function SettingsPage() {
  return (
    <div className="flex-1 overflow-y-auto bg-panel">
      <div className="mx-auto flex max-w-xl flex-col gap-4 p-6">
        <NotificationSettings />
        <SecuritySettings />
      </div>
    </div>
  );
}
