import { Search, X } from 'lucide-react';

export function SearchInput({ value, onChange, placeholder = 'Search...', className = '' }) {
  return (
    <div className={`position-relative ${className}`}>
      <Search
        size={15}
        className="position-absolute top-50 translate-middle-y text-muted-custom"
        style={{ left: 13, pointerEvents: 'none' }}
      />
      <input
        type="text"
        className="form-control ps-5 pe-4"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      {value && (
        <button
          type="button"
          className="btn btn-sm p-0 border-0 position-absolute top-50 translate-middle-y text-soft"
          style={{ right: 11 }}
          onClick={() => onChange('')}
          aria-label="Clear search"
        >
          <X size={14} />
        </button>
      )}
    </div>
  );
}
