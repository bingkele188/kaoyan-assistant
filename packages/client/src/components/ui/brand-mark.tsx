import type { ComponentProps } from 'react';

/** Shared, code-native brand mark: an open book, progress line and guiding star. */
export function BrandMark({ className, ...props }: ComponentProps<'svg'>) {
    return <svg viewBox="0 0 44 44" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true" {...props}>
        <path d="M5 12c6-3 11-2 17 2 6-4 11-5 17-2v25c-6-2-11-1-17 2-6-3-11-4-17-2Z" fill="currentColor" fillOpacity=".055" strokeWidth="1.8" />
        <path d="M22 15v24M11 19c2-.7 4-.4 6 .5M11 24c2-.7 4-.4 6 .5M27 29l4-4 3 2 5-7" strokeWidth="1.8" />
        <path d="m29 5 1.6-4 1.6 4 4 1.6-4 1.6-1.6 4L29 8.2l-4-1.6Z" fill="var(--studio-gold, #d8b66e)" stroke="none" />
    </svg>;
}
