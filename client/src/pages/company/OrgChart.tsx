import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Card, PageHeader, Skeleton } from '../../components/ui';
import { api } from '../../lib/api';
import { PersonDrawer } from '../shared/People';

interface Node { _id: string; name: string; designation?: string; reports: number }

function Level({ managerId, depth, onOpen }: { managerId?: string; depth: number; onOpen: (id: string) => void }) {
  const q = useQuery({ queryKey: ['org-chart', managerId ?? 'top'], queryFn: () => api.get<{ nodes: Node[] }>(`/org-chart${managerId ? `?managerId=${managerId}` : ''}`) });
  if (q.isLoading) return <Skeleton className="my-2 h-10" />;
  return (
    <ul className={depth ? 'ml-5 border-l border-zinc-200 pl-4' : ''}>
      {q.data?.nodes.map((n) => (
        <Row key={n._id} node={n} depth={depth} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function Row({ node, depth, onOpen }: { node: Node; depth: number; onOpen: (id: string) => void }) {
  const [open, setOpen] = useState(depth < 1);
  return (
    <li className="py-1">
      <div className="flex items-center gap-2">
        <button
          className="grid h-6 w-6 place-items-center rounded text-zinc-400 hover:bg-zinc-100 disabled:invisible"
          disabled={!node.reports}
          onClick={() => setOpen(!open)}
          aria-label={open ? 'Collapse' : 'Expand'}
          aria-expanded={open}
        >
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <button onClick={() => onOpen(node._id)} className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-left hover:bg-zinc-50">
          <Avatar name={node.name} size={30} />
          <span>
            <span className="block text-sm font-medium">{node.name}</span>
            <span className="block text-xs text-zinc-500">
              {node.designation}
              {node.reports > 0 && ` · ${node.reports} report${node.reports > 1 ? 's' : ''}`}
            </span>
          </span>
        </button>
      </div>
      {open && node.reports > 0 && <Level managerId={node._id} depth={depth + 1} onOpen={onOpen} />}
    </li>
  );
}

export default function OrgChart() {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <div>
      <PageHeader title="Org chart" subtitle="Built from each person's reporting manager. Click a name for details." />
      <Card>
        <Level depth={0} onOpen={setOpen} />
      </Card>
      <PersonDrawer id={open} onClose={() => setOpen(null)} onOpen={setOpen} />
    </div>
  );
}
