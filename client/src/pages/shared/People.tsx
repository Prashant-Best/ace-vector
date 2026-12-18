import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Mail, MapPin, Phone, Search } from 'lucide-react';
import { useState } from 'react';
import { Avatar, Badge, Card, Drawer, Empty, Input, PageHeader, Select, Skeleton, Table, Td } from '../../components/ui';
import { api, fmtDate } from '../../lib/api';

export interface PersonRow { _id: string; name: string; email: string; designation?: string; departmentId?: string; location?: string; status: string; employeeCode?: string; phone?: string; joiningDate?: string; managerId?: string }
export interface Dept { _id: string; name: string; headcount: number }

export function useDepartments() {
  return useQuery({ queryKey: ['departments'], queryFn: () => api.get<{ departments: Dept[] }>('/departments'), staleTime: 300_000 });
}

export default function People({ title = 'People', scope }: { title?: string; scope?: 'team' }) {
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<string | null>(null);
  const depts = useDepartments();
  const params = new URLSearchParams({ page: String(page), limit: '25', ...(q && { q }), ...(dept && { departmentId: dept }), ...(scope && { scope }) });
  const list = useQuery({
    queryKey: ['people', params.toString()],
    queryFn: () => api.get<{ items: PersonRow[]; total: number; full: boolean }>(`/people?${params}`),
    placeholderData: keepPreviousData,
  });
  const deptName = (id?: string) => depts.data?.departments.find((d) => d._id === id)?.name;
  const pages = Math.max(1, Math.ceil((list.data?.total ?? 0) / 25));

  return (
    <div>
      <PageHeader title={title} subtitle={list.data ? `${list.data.total} ${scope === 'team' ? 'people in your team' : 'employees'}` : ' '} />
      <Card pad={false}>
        <div className="flex flex-wrap gap-3 border-b border-zinc-100 p-4">
          <div className="relative min-w-60 flex-1">
            <Search size={16} className="absolute top-1/2 left-3 -translate-y-1/2 text-zinc-400" />
            <Input
              className="pl-9"
              placeholder="Search name, email or title"
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
              aria-label="Search people"
            />
          </div>
          {!scope && (
            <Select
              className="w-56"
              value={dept}
              onChange={(e) => {
                setDept(e.target.value);
                setPage(1);
              }}
              aria-label="Department"
            >
              <option value="">All departments</option>
              {depts.data?.departments.map((d) => (
                <option key={d._id} value={d._id}>
                  {d.name} ({d.headcount})
                </option>
              ))}
            </Select>
          )}
        </div>
        {list.isLoading ? (
          <div className="space-y-3 p-5">
            {Array.from({ length: 6 }, (_, i) => (
              <Skeleton key={i} className="h-9" />
            ))}
          </div>
        ) : !list.data?.items.length ? (
          <Empty title="No one matches">Try a different name or department.</Empty>
        ) : (
          <Table head={['Name', 'Title', 'Department', 'Location', list.data.full ? 'Code' : '']}>
            {list.data.items.map((p) => (
              <tr key={p._id} className="cursor-pointer hover:bg-zinc-50/80" onClick={() => setOpen(p._id)}>
                <Td>
                  <div className="flex items-center gap-3">
                    <Avatar name={p.name} />
                    <div className="min-w-0">
                      <div className="font-medium">{p.name}</div>
                      <div className="truncate text-xs text-zinc-500">{p.email}</div>
                    </div>
                  </div>
                </Td>
                <Td className="text-zinc-700">{p.designation}</Td>
                <Td className="text-zinc-700">{deptName(p.departmentId)}</Td>
                <Td className="text-zinc-500">{p.location}</Td>
                <Td className="tabular text-xs text-zinc-500">{list.data.full ? p.employeeCode : ''}</Td>
              </tr>
            ))}
          </Table>
        )}
        <div className="flex items-center justify-between border-t border-zinc-100 px-5 py-3 text-sm text-zinc-500">
          <span className="tabular">
            Page {page} of {pages}
          </span>
          <div className="flex gap-1">
            <button className="rounded-md p-1.5 hover:bg-zinc-100 disabled:opacity-30" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Previous page">
              <ChevronLeft size={18} />
            </button>
            <button className="rounded-md p-1.5 hover:bg-zinc-100 disabled:opacity-30" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label="Next page">
              <ChevronRight size={18} />
            </button>
          </div>
        </div>
      </Card>
      <PersonDrawer id={open} onClose={() => setOpen(null)} onOpen={setOpen} />
    </div>
  );
}

export function PersonDrawer({ id, onClose, onOpen }: { id: string | null; onClose: () => void; onOpen: (id: string) => void }) {
  const q = useQuery({
    queryKey: ['person', id],
    queryFn: () => api.get<{ person: PersonRow; manager?: { _id: string; name: string; designation?: string }; department?: { name: string }; reports: { _id: string; name: string; designation?: string }[]; full: boolean }>(`/people/${id}`),
    enabled: !!id,
  });
  const d = q.data;
  return (
    <Drawer open={!!id} onClose={onClose} title={d?.person.name ?? 'Person'}>
      {!d ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="space-y-6">
          <div className="flex items-center gap-4">
            <Avatar name={d.person.name} size={56} />
            <div>
              <div className="text-lg font-semibold">{d.person.name}</div>
              <div className="text-sm text-zinc-500">
                {d.person.designation}
                {d.department && ` · ${d.department.name}`}
              </div>
              <div className="mt-1.5 flex gap-2">
                <Badge color={d.person.status === 'employee' ? 'green' : 'blue'}>{d.person.status}</Badge>
                {d.person.employeeCode && <Badge>{d.person.employeeCode}</Badge>}
              </div>
            </div>
          </div>
          <dl className="grid grid-cols-1 gap-3 text-sm">
            <div className="flex items-center gap-2 text-zinc-700">
              <Mail size={15} className="text-zinc-400" /> {d.person.email}
            </div>
            {d.person.phone && (
              <div className="flex items-center gap-2 text-zinc-700">
                <Phone size={15} className="text-zinc-400" /> {d.person.phone}
              </div>
            )}
            {d.person.location && (
              <div className="flex items-center gap-2 text-zinc-700">
                <MapPin size={15} className="text-zinc-400" /> {d.person.location}
              </div>
            )}
            {d.full && d.person.joiningDate && <div className="text-zinc-500">Joined {fmtDate(d.person.joiningDate)}</div>}
          </dl>
          {!d.full && <p className="rounded-lg bg-zinc-50 px-3 py-2 text-xs text-zinc-500">You can see directory details only. Phone, joining date and records are visible to HR and the person's managers.</p>}
          {d.manager && (
            <div>
              <div className="mb-2 text-xs font-medium tracking-wide text-zinc-500 uppercase">Reports to</div>
              <button onClick={() => onOpen(d.manager!._id)} className="flex w-full items-center gap-3 rounded-lg border border-zinc-200 p-3 text-left hover:bg-zinc-50">
                <Avatar name={d.manager.name} />
                <div>
                  <div className="text-sm font-medium">{d.manager.name}</div>
                  <div className="text-xs text-zinc-500">{d.manager.designation}</div>
                </div>
              </button>
            </div>
          )}
          {!!d.reports.length && (
            <div>
              <div className="mb-2 text-xs font-medium tracking-wide text-zinc-500 uppercase">Direct reports ({d.reports.length})</div>
              <div className="divide-y divide-zinc-100 rounded-lg border border-zinc-200">
                {d.reports.map((r) => (
                  <button key={r._id} onClick={() => onOpen(r._id)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-zinc-50">
                    <Avatar name={r.name} size={28} />
                    <div className="text-sm">
                      {r.name} <span className="text-zinc-500">· {r.designation}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </Drawer>
  );
}
