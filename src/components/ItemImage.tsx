import { useState } from 'react';
import { PackageSearch } from 'lucide-react';

interface ItemImageProps {
  src: string | null;
  alt: string;
  category: string;
  className?: string;
}

export function ItemImage({ src, alt, category, className = 'w-full h-48' }: ItemImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-slate-100 text-slate-400 border-b border-slate-200 select-none ${className}`}
        aria-label={`${alt} placeholder`}
      >
        <PackageSearch className="w-8 h-8 mb-1.5 text-slate-400" strokeWidth={1.5} />
        <span className="text-xs font-medium text-slate-500 px-3 text-center truncate max-w-full">
          {category} · No photo attached
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover bg-slate-100 ${className}`}
    />
  );
}
