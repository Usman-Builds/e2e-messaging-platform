import { FaUserCircle } from "react-icons/fa";
import ProfileItem from "@/src/components/profile/ui/ProfileItem";
import EmptyState from "@/src/components/ui/EmptyState";
import Panes from "@/src/components/ui/Panes";
import { Column } from "@/src/components/ui/Panel";

export default function ProfilePage() {
  return (
    <Panes
      side={
        <Column title="Profile">
          <div className="scroll">
            <ProfileItem />
          </div>
        </Column>
      }
    >
      <EmptyState
        icon={<FaUserCircle size={90} />}
        title="Your profile"
        text="Your name, picture and about line are visible to your contacts, subject to your privacy settings."
      />
    </Panes>
  );
}
