import SettingsSidebar from "./SettingsSidebar";

export default function SettingsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {/* Settings sidebar */}
      <SettingsSidebar />

      {/* Main content */}
      <main className="flex min-w-0 flex-1 flex-col bg-panel">
        {children}
      </main>
    </>
  );
}
