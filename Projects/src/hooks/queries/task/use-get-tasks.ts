import { useState } from "react";
import {
  getBoardCacheVersion,
  markBoardCacheChanged,
} from "@/lib/board-cache-version";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { publishBoardToProjectStore } from "@/store/project";
import type { ProjectWithTasks } from "@/types/project";
import getTasks from "@/fetchers/task/get-tasks";

export function useGetTasks(projectId: string) {
  const queryClient = useQueryClient();
  const [progress, setProgress] =
    useState<Awaited<ReturnType<typeof getTasks>>>();
  const query = useQuery({
    queryKey: ["tasks", projectId],
    queryFn: async ({ signal }) => {
      setProgress(undefined);
      // Stamp this fetch so an overlapping task patch cannot land on pages
      // that are about to be replaced. Compare against the generation this
      // stamp creates; the stamp itself is not a newer edit.
      markBoardCacheChanged(queryClient, projectId);
      const versionOwnedByFetch = getBoardCacheVersion(
        queryClient,
        projectId,
        "",
      );
      const hasCachedBoard = !!queryClient.getQueryData(["tasks", projectId]);
      let invalidated = false;
      const unsubscribe = hasCachedBoard
        ? () => {}
        : queryClient.getQueryCache().subscribe((event) => {
            if (
              event.query.queryKey[0] !== "tasks" ||
              event.query.queryKey[1] !== projectId
            )
              return;
            if (event.type === "updated" && event.action.type === "invalidate")
              invalidated = true;
            if (
              event.type === "removed" ||
              (event.type === "updated" &&
                event.query.state.fetchStatus === "idle")
            ) {
              unsubscribe();
              if (
                invalidated &&
                !signal.aborted &&
                event.type === "updated" &&
                event.action.type === "success"
              ) {
                queueMicrotask(() => {
                  if (
                    signal.aborted ||
                    !queryClient.getQueryData(["tasks", projectId])
                  )
                    return;
                  void queryClient.invalidateQueries({
                    queryKey: ["tasks", projectId],
                  });
                });
              }
            }
          });
      try {
        const board = await getTasks(projectId, signal, (progress) => {
          if (!hasCachedBoard) {
            setProgress(progress);
            publishBoardToProjectStore(projectId, progress);
          }
        });
        // A mutation or realtime event during this fetch is newer than the
        // pages we just assembled. Keep that cache and ask for another pass.
        if (
          getBoardCacheVersion(queryClient, projectId, "") !==
          versionOwnedByFetch
        ) {
          const current = queryClient.getQueryData<ProjectWithTasks>([
            "tasks",
            projectId,
          ]);
          queueMicrotask(() => {
            if (signal.aborted) return;
            void queryClient.invalidateQueries({
              queryKey: ["tasks", projectId],
            });
          });
          if (current) return current;
        }
        return board;
      } catch (error) {
        unsubscribe();
        throw error;
      } finally {
        setProgress(undefined);
      }
    },
    refetchOnMount: true,
    refetchOnWindowFocus: true,
    enabled: !!projectId,
  });
  return {
    ...query,
    data: query.data ?? (query.isFetching ? progress : undefined),
  };
}
