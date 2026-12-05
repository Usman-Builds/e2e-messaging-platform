/** The Privy mark: a message with a keyhole. `app/icon.svg` is the same drawing. */
export default function Logo({
  size = 64,
  className,
}: {
  size?: number;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 64 64"
      width={size}
      height={size}
      className={className}
      aria-hidden
    >
      <rect width="64" height="64" rx="15" fill="#00a884" />
      <path
        fill="#fff"
        d="M32 11c-12.700 0-23 8.800-23 19.700 0 4.500 1.800 8.700 4.800 12L11 54l12.200-4.300c2.700 1.100 5.700 1.700 8.800 1.700 12.700 0 23-9.300 23-20.700S44.700 11 32 11z"
      />
      <path
        fill="#0b141a"
        d="M32 20.500a6.700 6.700 0 0 1 3.400 12.500L37.600 43H26.400l2.200-10A6.700 6.700 0 0 1 32 20.500z"
      />
    </svg>
  );
}
