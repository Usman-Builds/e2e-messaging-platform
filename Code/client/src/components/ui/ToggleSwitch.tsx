type Props = {
  checked: boolean;
  onChange: () => void;
  disabled?: boolean;
};

export default function ToggleSwitch({ checked, onChange, disabled }: Props) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={onChange}
      className="relative flex h-5 w-9 shrink-0 items-center disabled:cursor-not-allowed disabled:opacity-40 touch:before:absolute touch:before:-inset-3"
    >
      <span
        className={`h-3.5 w-full rounded-full transition-colors ${checked ? "bg-accent/50" : "bg-muted/40"}`}
      />
      <span
        className={`absolute h-5 w-5 rounded-full shadow transition-transform ${checked ? "translate-x-4 bg-accent" : "bg-[#f7f8fa] dark:bg-[#8696a0]"}`}
      />
    </button>
  );
}
