import ChatLayout from "@/src/components/chat/layout/Chatlayout";

export default function ChatsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <ChatLayout>{children}</ChatLayout>;
}
