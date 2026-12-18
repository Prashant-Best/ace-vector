import { useQuery } from '@tanstack/react-query';
import { Card, PageHeader, Skeleton, Table, Td } from '../../components/ui';
import { api } from '../../lib/api';

export default function Audit() {
  const q = useQuery({ queryKey: ['audit'], queryFn: () => api.get<{ items: { _id: string; actorName: string; action: string; target?: string; at: string }[] }>('/audit') });
  return (
    <div>
      <PageHeader title="Audit log" subtitle="Who did what and when. Entries cannot be edited." />
      <Card pad={false}>
        {q.isLoading ? (
          <Skeleton className="m-5 h-40" />
        ) : (
          <Table head={['When', 'Who', 'Action', 'Target']}>
            {q.data?.items.map((a) => (
              <tr key={a._id}>
                <Td className="tabular text-xs whitespace-nowrap text-zinc-500">{new Date(a.at).toLocaleString('en-IN')}</Td>
                <Td className="font-medium">{a.actorName}</Td>
                <Td>
                  <code className="rounded bg-zinc-100 px-1.5 py-0.5 text-xs">{a.action}</code>
                </Td>
                <Td className="text-zinc-600">{a.target}</Td>
              </tr>
            ))}
          </Table>
        )}
      </Card>
    </div>
  );
}
