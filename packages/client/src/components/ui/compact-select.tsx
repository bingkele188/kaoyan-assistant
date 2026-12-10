import { Children, isValidElement } from 'react';
import type { ReactNode } from 'react';
import { Select } from 'radix-ui';
import { Check, ChevronDown } from 'lucide-react';

// Native select popups ignore CSS height limits on Windows. A popper-backed
// list keeps the menu compact while retaining keyboard and focus handling.
export function CompactSelect({ value, onChange, children, className, disabled, ariaLabel }: {
    value: string | number;
    onChange: (event: { target: { value: string } }) => void;
    children: ReactNode;
    className?: string;
    disabled?: boolean;
    ariaLabel?: string;
}) {
    const options: { value: string; label: ReactNode }[] = [];
    function collect(nodes: ReactNode) {
        Children.forEach(nodes, (node) => {
            if (!isValidElement<{ value?: string | number; children?: ReactNode }>(node)) return;
            if (node.type === 'option') {
                options.push({ value: String(node.props.value ?? node.props.children ?? ''), label: node.props.children });
            } else if (node.props.children) collect(node.props.children);
        });
    }
    collect(children);
    return <Select.Root value={`item:${value}`} disabled={disabled} onValueChange={(next) => onChange({ target: { value: next.slice(5) } })}>
        <Select.Trigger aria-label={ariaLabel} className={`${className || ''} inline-flex min-w-0 items-center justify-between gap-3 text-left`}>
            <span className="truncate"><Select.Value /></span>
            <Select.Icon><ChevronDown className="size-4 shrink-0 text-slate-400" /></Select.Icon>
        </Select.Trigger>
        <Select.Portal>
            <Select.Content position="popper" sideOffset={5} collisionPadding={12} className="z-50 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-lg" style={{ width: 'var(--radix-select-trigger-width)', maxHeight: 'var(--radix-select-content-available-height)' }}>
                <Select.Viewport style={{ maxHeight: 'min(240px, var(--radix-select-content-available-height))', overflowY: 'auto' }}>
                    {options.map((option) => <Select.Item key={option.value} value={`item:${option.value}`} className="relative flex min-h-9 cursor-pointer select-none items-center rounded-lg py-2 pr-8 pl-3 text-sm text-slate-700 outline-none data-[highlighted]:bg-blue-50 data-[highlighted]:text-blue-700 data-[state=checked]:text-blue-700">
                        <Select.ItemText>{option.label}</Select.ItemText>
                        <Select.ItemIndicator className="absolute right-2"><Check className="size-4" /></Select.ItemIndicator>
                    </Select.Item>)}
                </Select.Viewport>
            </Select.Content>
        </Select.Portal>
    </Select.Root>;
}
