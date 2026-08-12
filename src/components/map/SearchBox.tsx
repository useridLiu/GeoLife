'use client';

import { useEffect, useRef, useState, useCallback } from 'react';
import { geocode, type GeocodingResult } from '@/lib/geocoding';

interface SearchBoxProps {
  placeholder?: string;
  onSelect: (result: GeocodingResult) => void;
  className?: string;
}

export function SearchBox({ placeholder = '搜索地点...', onSelect, className = '' }: SearchBoxProps) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GeocodingResult[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const handleSearch = useCallback((value: string) => {
    setQuery(value);
    if (timeoutRef.current) clearTimeout(timeoutRef.current);

    if (value.trim().length < 2) {
      setResults([]);
      setIsOpen(false);
      return;
    }

    timeoutRef.current = setTimeout(async () => {
      setIsSearching(true);
      const geocoded = await geocode(value);
      setResults(geocoded);
      setIsOpen(geocoded.length > 0);
      setIsSearching(false);
    }, 500);
  }, []);

  const handleSelect = useCallback((result: GeocodingResult) => {
    onSelect(result);
    setQuery(result.name);
    setIsOpen(false);
  }, [onSelect]);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative">
        <svg
          className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <circle cx="11" cy="11" r="8" />
          <path d="m21 21-4.3-4.3" strokeLinecap="round" />
        </svg>
        <input
          type="text"
          value={query}
          onChange={(e) => handleSearch(e.target.value)}
          placeholder={placeholder}
          className="w-full pl-10 pr-4 py-2.5 bg-white border border-border rounded-lg text-sm
                     focus:outline-none focus:ring-2 focus:ring-teal-700/20 focus:border-teal-700
                     placeholder:text-muted-foreground/60 shadow-sm"
        />
        {isSearching && (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">
            <div className="h-4 w-4 border-2 border-teal-700/30 border-t-teal-700 rounded-full animate-spin" />
          </div>
        )}
      </div>

      {isOpen && results.length > 0 && (
        <div className="absolute z-50 w-full mt-1 bg-white border border-border rounded-lg shadow-lg max-h-60 overflow-y-auto">
          {results.map((result, idx) => (
            <button
              key={`${result.lat}-${result.lng}-${idx}`}
              onClick={() => handleSelect(result)}
              className="w-full px-4 py-3 text-left hover:bg-muted/50 transition-colors
                         border-b border-border/50 last:border-b-0"
            >
              <div className="text-sm font-medium text-foreground truncate">
                {result.name}
              </div>
              <div className="text-xs text-muted-foreground truncate mt-0.5">
                {result.displayName}
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// Re-export for use in other components
export type { GeocodingResult };
