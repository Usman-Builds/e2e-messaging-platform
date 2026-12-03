import { FaLaptop } from "react-icons/fa";
import EmptyState from "@/src/components/ui/EmptyState";

export default function ChatsPage() {
  return (
    <EmptyState
      icon={<FaLaptop size={110} />}
      title="Privy Web"
      text="Send and receive messages, files and calls. Select a chat on the left, or start a new one."
    />
  );
}
