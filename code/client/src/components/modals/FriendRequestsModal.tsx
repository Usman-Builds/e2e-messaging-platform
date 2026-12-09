"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { errorMessage } from "@/src/endpoints/api";
import { ContactsService } from "@/src/services/contacts.service";
import Avatar from "../ui/Avatar";
import Modal from "../ui/Modal";

export default function FriendRequestsModal({
  onClose,
}: {
  onClose: () => void;
}) {
  const client = useQueryClient();
  const requests = useQuery({
    queryKey: ["friend-requests"],
    queryFn: ContactsService.incomingRequests,
  });

  const respond = async (id: number, accept: boolean) => {
    try {
      await ContactsService.respond(id, accept);
      void client.invalidateQueries({ queryKey: ["friend-requests"] });
      void client.invalidateQueries({ queryKey: ["contacts"] });
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  return (
    <Modal title="Friend requests" onClose={onClose}>
      {requests.isError && (
        <p className="text-sm text-red-500">Failed to load requests</p>
      )}
      {requests.data?.length === 0 && (
        <p className="text-sm text-muted">No pending requests</p>
      )}
      {requests.data?.map(({ id, sender }) => (
        <div key={id} className="flex flex-wrap items-center gap-3">
          <Avatar name={sender.name} src={sender.avatar} />
          <div className="min-w-32 flex-1">
            <p className="truncate">{sender.name}</p>
            <p className="truncate text-xs text-muted">@{sender.username}</p>
          </div>
          {/* drop under the name where the two do not fit beside it */}
          <div className="ml-auto flex items-center gap-3">
            <button className="btn" onClick={() => respond(id, true)}>
              Accept
            </button>
            <button className="btn-ghost" onClick={() => respond(id, false)}>
              Reject
            </button>
          </div>
        </div>
      ))}
    </Modal>
  );
}
