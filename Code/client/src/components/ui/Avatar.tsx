import Image from "next/image";
import { FaUser, FaUsers } from "react-icons/fa";

const sizes = { sm: 36, md: 49, lg: 64, xl: 200 };

export default function Avatar({
  src,
  name,
  size = "md",
  online,
  group,
}: {
  src?: string | null;
  name: string;
  size?: keyof typeof sizes;
  online?: boolean;
  group?: boolean;
}) {
  const dimension = sizes[size];
  const Placeholder = group ? FaUsers : FaUser;
  return (
    <div
      className="relative shrink-0"
      style={{ width: dimension, height: dimension }}
    >
      {src ? (
        <Image
          src={src}
          alt={name}
          width={dimension}
          height={dimension}
          // avatars can come from any https host
          unoptimized
          className="h-full w-full rounded-full object-cover"
        />
      ) : (
        <div
          role="img"
          aria-label={name}
          className="flex h-full w-full items-end justify-center overflow-hidden rounded-full bg-[#dfe5e7] text-white dark:bg-[#6a7175] dark:text-[#cfd4d6]"
        >
          <Placeholder
            size={dimension * (group ? 0.65 : 0.7)}
            className={group ? "mb-[18%]" : ""}
          />
        </div>
      )}
      {online && (
        <span
          title="online"
          className="absolute bottom-0.5 right-0.5 h-3 w-3 rounded-full border-2 border-panel bg-badge"
        />
      )}
    </div>
  );
}
