import {
  FaCheck,
  FaCheckDouble,
  FaExclamationCircle,
  FaRegClock,
} from "react-icons/fa";
import type { Chat, Message } from "@/src/types/api";

/** Sent, delivered (two grey) or read (two blue) for your own messages. */
export default function Ticks({
  message,
  chat,
}: {
  message: Message;
  chat: Chat;
}) {
  if (message.status === "failed") {
    return <FaExclamationCircle className="shrink-0 text-red-500" title="Not sent" />;
  }
  if (message.status !== "sent") {
    return <FaRegClock className="shrink-0" title="Sending" />;
  }
  const others = chat.participants.length - 1;
  const read = message.receipts.filter((r) => r.readAt).length;
  const delivered = message.receipts.filter((r) => r.deliveredAt).length;
  if (others > 0 && read >= others) {
    return <FaCheckDouble className="shrink-0 text-[#53bdeb]" title="Read" />;
  }
  if (others > 0 && delivered >= others) {
    return <FaCheckDouble className="shrink-0" title="Delivered" />;
  }
  return <FaCheck className="shrink-0" title="Sent" />;
}
