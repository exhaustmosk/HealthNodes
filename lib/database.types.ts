/**
 * Hand-authored typings that mirror supabase/migrations/0001_init.sql.
 *
 * You can regenerate this file from your live project at any time with:
 *   npx supabase gen types typescript --project-id <ref> > lib/database.types.ts
 */

export type VaultRecordStatus = "verified" | "pending" | "expired";
export type AppointmentType = "In-person" | "Video";
export type AppointmentStatus = "upcoming" | "completed" | "cancelled";
export type RequestStatus = "pending" | "approved" | "rejected";
export type ConsentStatus = "active" | "revoked" | "expired";
export type NodeGroup = "Root" | "Hub" | "SubHub" | "LeafData" | "Alert";
export type ActivityType = "verification" | "scan" | "access" | "security";

type Timestamps = { created_at: string };

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          full_name: string;
          health_handle: string | null;
          greeting: string;
          security_score: number;
          seeded: boolean;
          preferences: Record<string, unknown> | null;
        } & Timestamps;
        Insert: {
          id: string;
          full_name?: string;
          health_handle?: string | null;
          greeting?: string;
          security_score?: number;
          seeded?: boolean;
          preferences?: Record<string, unknown> | null;
        };
        Update: Partial<Database["public"]["Tables"]["profiles"]["Insert"]>;
        Relationships: [];
      };
      vault_categories: {
        Row: {
          id: string;
          user_id: string;
          slug: string;
          label: string;
          icon: string;
          description: string;
          sort_order: number;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          slug: string;
          label: string;
          icon: string;
          description?: string;
          sort_order?: number;
        };
        Update: Partial<Database["public"]["Tables"]["vault_categories"]["Insert"]>;
        Relationships: [];
      };
      vault_records: {
        Row: {
          id: string;
          user_id: string;
          category_id: string;
          title: string;
          subtitle: string;
          record_date: string | null;
          provider: string;
          status: VaultRecordStatus;
          encrypted: boolean;
          tags: string[];
          summary: string;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          category_id: string;
          title: string;
          subtitle?: string;
          record_date?: string | null;
          provider?: string;
          status?: VaultRecordStatus;
          encrypted?: boolean;
          tags?: string[];
          summary?: string;
        };
        Update: Partial<Database["public"]["Tables"]["vault_records"]["Insert"]>;
        Relationships: [];
      };
      doctors: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          specialty: string;
          hospital: string;
          rating: number;
          available: string;
          phone: string;
          email: string;
          next_slot: string;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          specialty?: string;
          hospital?: string;
          rating?: number;
          available?: string;
          phone?: string;
          email?: string;
          next_slot?: string;
        };
        Update: Partial<Database["public"]["Tables"]["doctors"]["Insert"]>;
        Relationships: [];
      };
      appointments: {
        Row: {
          id: string;
          user_id: string;
          doctor_id: string | null;
          doctor_name: string;
          specialty: string;
          hospital: string;
          apt_date: string;
          apt_time: string;
          type: AppointmentType;
          status: AppointmentStatus;
          notes: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          doctor_id?: string | null;
          doctor_name: string;
          specialty?: string;
          hospital?: string;
          apt_date: string;
          apt_time: string;
          type?: AppointmentType;
          status?: AppointmentStatus;
          notes?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["appointments"]["Insert"]>;
        Relationships: [];
      };
      access_requests: {
        Row: {
          id: string;
          user_id: string;
          entity: string;
          doctor: string;
          department: string;
          purpose: string;
          requested_nodes: string[];
          not_requested_nodes: string[];
          access_duration: string;
          risk_score: string;
          ai_summary: string;
          verified: boolean;
          status: RequestStatus;
          requested_at: string;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          entity: string;
          doctor?: string;
          department?: string;
          purpose?: string;
          requested_nodes?: string[];
          not_requested_nodes?: string[];
          access_duration?: string;
          risk_score?: string;
          ai_summary?: string;
          verified?: boolean;
          status?: RequestStatus;
          requested_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["access_requests"]["Insert"]>;
        Relationships: [];
      };
      consent_tokens: {
        Row: {
          id: string;
          user_id: string;
          request_id: string | null;
          grantee: string;
          scope: string;
          status: ConsentStatus;
          expires_at: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          request_id?: string | null;
          grantee: string;
          scope?: string;
          status?: ConsentStatus;
          expires_at?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["consent_tokens"]["Insert"]>;
        Relationships: [];
      };
      security_logs: {
        Row: {
          id: string;
          user_id: string;
          message: string;
          icon: string;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          message: string;
          icon?: string;
        };
        Update: Partial<Database["public"]["Tables"]["security_logs"]["Insert"]>;
        Relationships: [];
      };
      activity_log: {
        Row: {
          id: string;
          user_id: string;
          title: string;
          subtitle: string;
          type: ActivityType;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          title: string;
          subtitle?: string;
          type?: ActivityType;
        };
        Update: Partial<Database["public"]["Tables"]["activity_log"]["Insert"]>;
        Relationships: [];
      };
      graph_nodes: {
        Row: {
          id: string;
          user_id: string;
          parent_id: string | null;
          label: string;
          node_group: NodeGroup;
          level: number;
          is_alert: boolean;
          node_type: string | null;
          record_id: string | null;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          parent_id?: string | null;
          label: string;
          node_group?: NodeGroup;
          level?: number;
          is_alert?: boolean;
          node_type?: string | null;
          record_id?: string | null;
        };
        Update: Partial<Database["public"]["Tables"]["graph_nodes"]["Insert"]>;
        Relationships: [];
      };
      graph_edges: {
        Row: {
          id: string;
          user_id: string;
          source_id: string;
          target_id: string;
          is_cross_link: boolean;
        } & Timestamps;
        Insert: {
          id?: string;
          user_id: string;
          source_id: string;
          target_id: string;
          is_cross_link?: boolean;
        };
        Update: Partial<Database["public"]["Tables"]["graph_edges"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      seed_demo_data: {
        Args: Record<string, never>;
        Returns: undefined;
      };
      my_graph: {
        Args: Record<string, never>;
        Returns: GraphPayload;
      };
      graph_descendants: {
        Args: { p_root: string };
        Returns: {
          id: string;
          parent_id: string | null;
          label: string;
          node_group: NodeGroup;
          level: number;
          is_alert: boolean;
          depth: number;
          path: string[];
        }[];
      };
    };
    Enums: {
      vault_record_status: VaultRecordStatus;
      appointment_type: AppointmentType;
      appointment_status: AppointmentStatus;
      request_status: RequestStatus;
      consent_status: ConsentStatus;
      node_group: NodeGroup;
      activity_type: ActivityType;
    };
    CompositeTypes: Record<string, never>;
  };
};

/** Shape returned by the my_graph() RPC, consumed by the force-graph WebView. */
export type GraphPayload = {
  nodes: {
    id: string;
    label: string;
    group: NodeGroup;
    level: number;
    isAlert: boolean;
    parentId: string | null;
    nodeType: string | null;
  }[];
  links: {
    source: string;
    target: string;
    isCrossLink: boolean;
  }[];
};
