import { useQuery } from "@tanstack/react-query";
import { useTranslation } from "react-i18next";
import { client } from "@karamah/projects-libs";
import { SectionHeader } from "./section-header";

type CountRow = {
  name?: string;
  email?: string;
  open?: number;
  overdue?: number;
  dueThisWeek?: number;
  estimatedHoursThisWeek?: number;
};

type Overview = {
  people?: CountRow[];
  projects?: CountRow[];
};

async function loadOverview(workspaceId: string): Promise<Overview> {
  const response = await client.task.overview.$get({
    query: { workspaceId },
  });
  if (!response.ok) throw new Error("Workload counts could not be loaded.");
  return response.json();
}

function CountTable({ rows }: { rows: CountRow[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-muted-foreground text-xs">
          <tr>
            <th className="py-1.5 font-medium">Name</th>
            <th className="py-1.5 text-right font-medium tabular-nums">Open</th>
            <th className="py-1.5 text-right font-medium tabular-nums">Overdue</th>
            <th className="py-1.5 text-right font-medium tabular-nums">This week</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.email || row.name} className="border-border/60 border-t">
              <td className="max-w-48 truncate py-1.5">{row.name || row.email}</td>
              <td className="py-1.5 text-right tabular-nums">{row.open || 0}</td>
              <td className="py-1.5 text-right tabular-nums">{row.overdue || 0}</td>
              <td className="py-1.5 text-right tabular-nums">{row.dueThisWeek || 0}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function WorkloadCounts({ workspaceId }: { workspaceId: string }) {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ["workspace-overview", workspaceId],
    queryFn: () => loadOverview(workspaceId),
  });
  const people = (query.data?.people || []).filter((row) => row.open);
  const projects = (query.data?.projects || []).filter((row) => row.open);

  return (
    <section className="flex flex-col gap-3">
      <SectionHeader title={t("workspace:home.workload.title")} />
      {query.isError ? (
        <p role="alert" className="text-muted-foreground text-sm">
          {t("workspace:home.workload.loadError")}
        </p>
      ) : query.isPending ? (
        <p className="text-muted-foreground text-sm">{t("common:empty.loading")}</p>
      ) : !people.length && !projects.length ? (
        <p className="text-muted-foreground text-sm">{t("workspace:home.workload.empty")}</p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <CountTable rows={people} />
          <CountTable rows={projects} />
        </div>
      )}
    </section>
  );
}
