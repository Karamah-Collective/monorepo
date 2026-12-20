import type { QueryClient } from "@tanstack/react-query";
import { create } from "zustand";
import type { ProjectWithTasks } from "@/types/project";

const useProjectStore = create<{
  project: ProjectWithTasks | undefined;
  setProject: (updatedProject: ProjectWithTasks | undefined) => void;
}>((set) => ({
  project: undefined,
  setProject: (updatedProject) => set(() => ({ project: updatedProject })),
}));

export function publishBoardToProjectStore(
  projectId: string,
  board: ProjectWithTasks | undefined,
) {
  if (!board || board.id !== projectId) return;
  const { project, setProject } = useProjectStore.getState();
  if (project === board) return;
  if (!project || project.id === projectId) setProject(board);
}

// Board, list, and backlog render this store, not the query cache. A label,
// status, or title write updates ["tasks", projectId] immediately; this
// subscription copies that write into the open view before the refetch.
let boardSyncClient: QueryClient | null = null;
export function syncOpenBoard(client: QueryClient) {
  if (boardSyncClient === client) return () => {};
  boardSyncClient = client;
  return client.getQueryCache().subscribe((event) => {
    if (event.type !== "updated" || event.action.type !== "success") return;
    if (event.query.queryKey[0] !== "tasks" || event.query.queryKey.length !== 2)
      return;
    const projectId = event.query.queryKey[1];
    if (typeof projectId !== "string") return;
    const data = event.query.state.data;
    if (!data || typeof data !== "object" || !("columns" in data)) return;
    publishBoardToProjectStore(projectId, data as ProjectWithTasks);
  });
}

export default useProjectStore;
