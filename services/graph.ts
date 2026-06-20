import type { GraphPayload } from "@/lib/database.types";
import { supabase } from "@/lib/supabase";

/** Full Health Brain graph for the signed-in user (nodes + tree/cross edges). */
export async function fetchGraph(): Promise<GraphPayload> {
  const { data, error } = await supabase.rpc("my_graph");
  if (error) throw error;
  return (data as GraphPayload) ?? { nodes: [], links: [] };
}

const PARENT_BY_TYPE: Record<string, string> = {
  Medication: "Medications",
  Provider: "Providers",
};

export type AddLeafInput = {
  userId: string;
  label: string;
  nodeType: string;
};

/**
 * Attach a newly-extracted entity to the graph using the adjacency-list model:
 * pick the most relevant SubHub by node type, else fall back to the Root node.
 */
export async function addGraphLeaf({ userId, label, nodeType }: AddLeafInput): Promise<void> {
  const parentLabel = PARENT_BY_TYPE[nodeType];

  const { data: parents, error: parentErr } = await supabase
    .from("graph_nodes")
    .select("id, label, node_group, parent_id")
    .order("level", { ascending: true });
  if (parentErr) throw parentErr;

  const parent =
    (parentLabel && parents?.find((n) => n.label === parentLabel)) ||
    parents?.find((n) => n.node_group === "Root") ||
    null;

  const { error } = await supabase.from("graph_nodes").insert({
    user_id: userId,
    parent_id: parent?.id ?? null,
    label,
    node_group: "LeafData",
    level: 3,
    node_type: nodeType,
  });
  if (error) throw error;
}
