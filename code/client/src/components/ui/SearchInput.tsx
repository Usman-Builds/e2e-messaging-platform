import { FaSearch } from "react-icons/fa";

export default function SearchInput({
  value,
  onChange,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <label className="mx-3 mb-2 flex shrink-0 items-center gap-3 rounded-lg border border-transparent bg-bg px-4 focus-within:border-accent">
      <FaSearch size={13} className="text-muted" />
      <input
        className="w-full bg-transparent py-2 text-sm outline-none placeholder:text-muted"
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
