import ProfileSidebar from './ProfileSidebar';

export default function ProfileLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      {/* Profile sidebar */}
      <ProfileSidebar />

      {/* Main content */}
      <main className="flex min-w-0 flex-1 flex-col bg-panel">
        {children}
      </main>
    </>
  );
}
