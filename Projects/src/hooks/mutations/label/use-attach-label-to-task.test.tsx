import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import queryClient from "@/query-client";
import useProjectStore, { syncOpenBoard } from "@/store/project";
import type { ProjectWithTasks } from "@/types/project";
import useAttachLabelToTask from "./use-attach-label-to-task";

const { attach } = vi.hoisted(() => ({ attach: vi.fn() }));
vi.mock("@/fetchers/label/attach-label-to-task", () => ({ default: attach }));

const label = {
  id: "label-bug",
  name: "bug",
  color: "red",
  taskId: "task-1",
  workspaceId: "workspace-1",
};

function board(): ProjectWithTasks {
  return {
    id: "project-1",
    workspaceId: "workspace-1",
    name: "Project",
    slug: "PROJ",
    statistics: {
      completionPercentage: 0,
      totalTasks: 1,
      dueDate: null,
    },
    columns: [
      {
        id: "todo",
        slug: "todo",
        name: "Todo",
        isFinal: false,
        tasks: [
          {
            id: "task-1",
            title: "Task 1",
            number: 1,
            description: null,
            status: "todo",
            priority: null,
            startDate: null,
            dueDate: null,
            position: 0,
            createdAt: "2026-04-16T00:00:00.000Z",
            updatedAt: "2026-04-16T00:00:00.000Z",
            userId: null,
            projectId: "project-1",
            labels: [],
          },
        ],
      },
    ],
    plannedTasks: [],
    archivedTasks: [],
  } as ProjectWithTasks;
}

afterEach(() => {
  cleanup();
  useProjectStore.getState().setProject(undefined);
});

beforeEach(() => {
  attach.mockReset();
});

describe("attach label cache state", () => {
  it("shows the label on the open board before the board refetch finishes", async () => {
    syncOpenBoard(queryClient);
    const project = board();
    queryClient.setQueryData(["tasks", project.id], project);
    useProjectStore.getState().setProject(project);
    attach.mockResolvedValue(label);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    const { result } = renderHook(() => useAttachLabelToTask(), { wrapper });

    await act(async () => {
      await result.current.mutateAsync({
        labelId: label.id,
        taskId: label.taskId,
      });
    });

    const cached = queryClient.getQueryData<ProjectWithTasks>([
      "tasks",
      project.id,
    ]);
    expect(cached?.columns[0]?.tasks[0]?.labels).toEqual([
      { id: label.id, name: label.name, color: label.color },
    ]);
    expect(useProjectStore.getState().project?.columns[0]?.tasks[0]?.labels).toEqual([
      { id: label.id, name: label.name, color: label.color },
    ]);
    queryClient.clear();
  });
});
