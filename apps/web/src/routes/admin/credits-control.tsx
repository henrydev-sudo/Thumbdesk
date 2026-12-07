import { formatCredits, MC_PER_CREDIT, type OrganizationSummary } from '@thumbdesk/shared';
import { useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Input, Segmented } from '@/components/ui/field';
import { errorMessage } from '@/lib/api';
import { useAddCredits } from './use-organizations';

/**
 * Credits bought by bank transfer (grant, with the transfer reference) or a correction
 * (adjust, with its reason). One key per opened form: a retried click books once.
 */
export function CreditsControl({ org }: { org: OrganizationSummary }) {
  const add = useAddCredits();
  const [isOpen, setIsOpen] = useState(false);
  const [kind, setKind] = useState<'grant' | 'adjust'>('grant');
  const [credits, setCredits] = useState('');
  const [note, setNote] = useState('');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const amountMc = Math.round(Number(credits) * MC_PER_CREDIT);
  const open = () => {
    add.reset();
    setKind('grant');
    setCredits('');
    setNote('');
    setKey(crypto.randomUUID());
    setIsOpen(true);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const request = kind === 'grant' ? { kind, amountMc, reference: note, idempotencyKey: key } : { kind, amountMc, reason: note, idempotencyKey: key };
    add.mutate({ id: org.id, request }, { onSuccess: () => setIsOpen(false) });
  };
  if (!isOpen) {
    return (
      <div className="flex flex-col items-start">
        <span className="num whitespace-nowrap text-sm">{formatCredits(org.balanceMc)}</span>
        <Button size="sm" variant="ghost" className="-ml-2.5" onClick={open}>
          Add credits
        </Button>
      </div>
    );
  }
  const isValid = Number.isFinite(amountMc) && amountMc !== 0 && (kind === 'adjust' || amountMc > 0) && note.trim().length > 0;
  return (
    <form onSubmit={submit} className="w-64 space-y-2">
      <Segmented
        ariaLabel="Kind of entry"
        value={kind}
        onChange={setKind}
        options={[
          { value: 'grant', label: 'Payment' },
          { value: 'adjust', label: 'Correction' },
        ]}
      />
      <label className="block text-xs text-text-2">
        {kind === 'grant' ? 'Credits bought' : 'Credits to add (negative to take back)'}
        <Input type="number" step={0.001} min={kind === 'grant' ? 0.001 : undefined} required inputMode="decimal" value={credits} onChange={(e) => setCredits(e.target.value)} />
      </label>
      <label className="block text-xs text-text-2">
        {kind === 'grant' ? 'Transfer reference' : 'Reason'}
        <Input required minLength={kind === 'adjust' ? 5 : 1} maxLength={kind === 'grant' ? 120 : 300} value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <p className="text-[11px] text-text-3">Sổ credit chỉ thêm dòng, không sửa được. Bạn kiểm tra số trước khi lưu.</p>
      <div className="flex gap-1">
        <Button type="submit" size="sm" variant="outline" disabled={add.isPending || !isValid}>
          {add.isPending ? 'Saving…' : `${kind === 'grant' ? 'Add' : 'Adjust by'} ${isValid ? formatCredits(amountMc) : '…'} credit`}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setIsOpen(false)}>
          Cancel
        </Button>
      </div>
      {add.isError && <p className="text-xs text-danger">{errorMessage(add.error)}</p>}
    </form>
  );
}
