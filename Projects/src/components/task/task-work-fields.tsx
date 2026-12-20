import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useUpdateTask } from "@/hooks/mutations/task/use-update-task";
import useGetTask from "@/hooks/queries/task/use-get-task";
import { toast } from "@/lib/toast";

export function TaskWorkFields({ taskId }: { taskId: string }) {
  const { t } = useTranslation();
  const { data: task } = useGetTask(taskId);
  const { mutateAsync } = useUpdateTask();
  const [driveUrl, setDriveUrl] = useState("");
  const [hours, setHours] = useState("");
  useEffect(() => {
    setDriveUrl(task?.driveUrl || "");
    setHours(task?.estimatedHours == null ? "" : String(task.estimatedHours));
  }, [task?.driveUrl, task?.estimatedHours, task?.id]);

  if (!task) return null;

  const save = async (next: { driveUrl?: string; estimatedHours?: number | null }) => {
    try {
      await mutateAsync({ ...task, ...next });
    } catch (error) {
      toast.error(t("tasks:workFields.saveError"), {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${taskId}-drive`}>{t("tasks:workFields.drive")}</Label>
        <Input
          id={`${taskId}-drive`}
          value={driveUrl}
          placeholder="https://drive.google.com/..."
          onChange={(event) => setDriveUrl(event.target.value)}
          onBlur={() => {
            if (driveUrl !== (task.driveUrl || "")) void save({ driveUrl });
          }}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${taskId}-hours`}>{t("tasks:workFields.hours")}</Label>
        <Input
          id={`${taskId}-hours`}
          inputMode="decimal"
          value={hours}
          placeholder="0"
          onChange={(event) => setHours(event.target.value)}
          onBlur={() => {
            const estimatedHours = hours.trim() === "" ? null : Number(hours);
            if (estimatedHours !== task.estimatedHours) void save({ estimatedHours });
          }}
        />
      </div>
    </div>
  );
}
