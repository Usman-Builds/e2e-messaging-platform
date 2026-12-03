import Image from "next/image";

const sizes = { sm: 32, md: 40, lg: 56, xl: 96 };

export default function Avatar({
  src,
  name,
  size = "md",
  online,
}: {
  src?: string | null;
  name: string;
  size?: keyof typeof sizes;
  online?: boolean;
}) {
  const dimension = sizes[size];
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
          className="flex h-full w-full select-none items-center justify-center rounded-full bg-accent font-semibold text-white"
          style={{ fontSize: dimension / 2.5 }}
        >
          {name.charAt(0).toUpperCase()}
        </div>
      )}
      {online && (
        <span
          title="online"
          className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-panel bg-green-400"
        />
      )}
    </div>
  );
}
