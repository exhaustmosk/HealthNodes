import type { GraphPayload, NodeGroup } from "@/lib/database.types";
import type {
  AccessRequest,
  Appointment,
  ConsentToken,
  Doctor,
  VaultCategory,
} from "@/lib/models";

type GNode = GraphPayload["nodes"][number];

export type AugmentInputs = {
  doctors: Doctor[];
  appointments: Appointment[];
  requests: AccessRequest[];
  consents: ConsentToken[];
  categories: VaultCategory[];
};

/**
 * Project the user's live records (doctors, appointments, access requests,
 * consents, vault records) onto the Health Brain graph as a systematic,
 * arbitrarily-deep web.
 *
 * Hierarchy (tree links, solid):
 *   Root
 *    ├─ Medical history
 *    │   ├─ Providers ──> Doctor ──> Hospital/Institution
 *    │   ├─ Appointments ──> Appointment
 *    │   └─ Health Records ──> Category ──> Record
 *    └─ Security
 *        ├─ Access Requests ──> Request ──> Department
 *        └─ Active Consents ──> Consent
 *
 * Cross-silo links (dotted, glowing):
 *   Appointment ⇢ Doctor, Access Request ⇢ Doctor, Consent ⇢ Access Request
 */
export function augmentGraph(
  base: GraphPayload,
  input: AugmentInputs,
): GraphPayload {
  const nodes: GNode[] = base.nodes.map((n) => ({ ...n }));
  const links = base.links.map((l) => ({ ...l }));

  const ids = new Set(nodes.map((n) => n.id));
  const idByLabel = new Map<string, string>();
  for (const n of nodes) if (!idByLabel.has(n.label)) idByLabel.set(n.label, n.id);

  const rootId = nodes.find((n) => n.group === "Root")?.id ?? null;

  function add(node: GNode) {
    if (ids.has(node.id)) return;
    nodes.push(node);
    ids.add(node.id);
    if (!idByLabel.has(node.label)) idByLabel.set(node.label, node.id);
  }
  function tree(parentId: string, node: Omit<GNode, "parentId">) {
    add({ ...node, parentId });
    links.push({ source: parentId, target: node.id, isCrossLink: false });
  }
  function cross(a: string, b: string) {
    if (ids.has(a) && ids.has(b)) links.push({ source: a, target: b, isCrossLink: true });
  }
  function leaf(
    id: string,
    label: string,
    parentId: string,
    nodeType: string,
    opts?: { level?: number; group?: NodeGroup; isAlert?: boolean },
  ) {
    tree(parentId, {
      id,
      label,
      group: opts?.group ?? "LeafData",
      level: opts?.level ?? 3,
      isAlert: opts?.isAlert ?? false,
      nodeType,
    });
  }
  /** Find an existing sub-hub by label, else create one under `parentId`. */
  function sub(label: string, parentId: string | null, synId: string): string | null {
    const existing = idByLabel.get(label);
    if (existing) return existing;
    if (!parentId) return null;
    tree(parentId, {
      id: synId,
      label,
      group: "SubHub",
      level: 2,
      isAlert: false,
      nodeType: "Section",
    });
    return synId;
  }

  const historyId = idByLabel.get("Medical history") ?? rootId;
  const securityId = idByLabel.get("Security") ?? rootId;

  // ── Providers → Doctor → Hospital/Institution ──────────────────────────────
  const doctorNodeById = new Map<string, string>();
  const doctorNodeByName = new Map<string, string>();
  if (input.doctors.length) {
    const providersId = sub("Providers", historyId, "syn:sub:providers");
    if (providersId) {
      for (const d of input.doctors) {
        const docNode = `syn:doctor:${d.id}`;
        leaf(docNode, d.name, providersId, "Provider");
        doctorNodeById.set(d.id, docNode);
        doctorNodeByName.set(d.name.toLowerCase(), docNode);
        if (d.specialty) {
          leaf(`syn:spec:${d.id}`, d.specialty, docNode, "Specialty", { level: 4 });
        }
        if (d.hospital) {
          // Institutions can be shared across doctors — keep one node per name.
          const instId = `syn:inst:${d.hospital.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
          if (!ids.has(instId)) {
            leaf(instId, d.hospital, docNode, "Institution", { level: 4 });
          } else {
            links.push({ source: docNode, target: instId, isCrossLink: false });
          }
        }
      }
    }
  }

  // ── Appointments ───────────────────────────────────────────────────────────
  if (input.appointments.length) {
    const apptSub = sub("Appointments", historyId, "syn:sub:appointments");
    if (apptSub) {
      for (const a of input.appointments) {
        const id = `syn:appt:${a.id}`;
        const when = [a.date, a.time].filter(Boolean).join(" · ");
        leaf(id, `${a.doctorName || "Appointment"}${when ? " — " + when : ""}`, apptSub, "Appointment");
        const docNode = a.doctorId ? doctorNodeById.get(a.doctorId) : undefined;
        if (docNode) cross(id, docNode);
      }
    }
  }

  // ── Health Records → Category → Record ─────────────────────────────────────
  const recordCategories = input.categories.filter((c) => c.records.length > 0);
  if (recordCategories.length) {
    const recSub = sub("Health Records", historyId, "syn:sub:records");
    if (recSub) {
      for (const cat of recordCategories) {
        const catId = `syn:vcat:${cat.id}`;
        tree(recSub, {
          id: catId,
          label: cat.label,
          group: "SubHub",
          level: 3,
          isAlert: false,
          nodeType: "Category",
        });
        for (const r of cat.records) {
          leaf(`syn:vrec:${r.id}`, r.title, catId, "Record", {
            level: 4,
            isAlert: r.status === "expired",
          });
        }
      }
    }
  }

  // ── Access Requests → Department (cross-link to Doctor) ─────────────────────
  if (input.requests.length) {
    const reqSub = sub("Access Requests", securityId, "syn:sub:requests");
    if (reqSub) {
      for (const r of input.requests) {
        const id = `syn:req:${r.id}`;
        const isAlert = /high|critical/i.test(r.riskScore ?? "");
        leaf(id, r.entity || "Access Request", reqSub, "AccessRequest", {
          isAlert,
          group: isAlert ? "Alert" : "LeafData",
        });
        if (r.department) {
          leaf(`syn:reqdept:${r.id}`, r.department, id, "Department", { level: 4 });
        }
        const docNode = r.doctor ? doctorNodeByName.get(r.doctor.toLowerCase()) : undefined;
        if (docNode) cross(id, docNode);
      }
    }
  }

  // ── Active Consents (cross-link to matching request entity) ────────────────
  if (input.consents.length) {
    const conSub = sub("Active Consents", securityId, "syn:sub:consents");
    if (conSub) {
      for (const c of input.consents) {
        const id = `syn:consent:${c.id}`;
        const label = c.scope ? `${c.grantee} · ${c.scope}` : c.grantee;
        leaf(id, label || "Consent", conSub, "Consent");
        const reqMatch = input.requests.find(
          (r) => r.entity && c.grantee && r.entity.toLowerCase() === c.grantee.toLowerCase(),
        );
        if (reqMatch) cross(id, `syn:req:${reqMatch.id}`);
      }
    }
  }

  return { nodes, links };
}
