import ChatSidebar from './ChatSidebar';

export default function ChatLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    
      <div className="flex flex-1 overflow-hidden">
        
        {/* Contacts sidebar */}
        <ChatSidebar />

        {/* Main content */}
        <main className="flex min-w-0 flex-1 flex-col bg-panel">
          {children}
        </main>
      </div>
  );
}
