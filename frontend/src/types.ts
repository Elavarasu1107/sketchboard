export type ToolType =
  | "select"
  | "pen"
  | "rect"
  | "ellipse"
  | "line"
  | "arrow"
  | "text"
  | "sticky"
  | "eraser";

export type ElementType = "pen" | "rect" | "ellipse" | "line" | "arrow" | "text" | "sticky";

export interface Point {
  x: number;
  y: number;
  p?: number;
}

export interface ArrowBinding {
  elementId: string;
}

export interface ElementData {
  stroke?: string;
  fill?: string;
  strokeWidth?: number;
  strokeStyle?: "solid" | "dashed";
  opacity?: number;
  points?: Point[];
  text?: string;
  textColor?: string;
  fontSize?: number;
  fontWeight?: "normal" | "bold";
  textAlign?: "left" | "center" | "right";
  groupId?: string;
  routing?: "straight" | "elbow" | "curved";
  startBinding?: ArrowBinding;
  endBinding?: ArrowBinding;
}

export interface BoardElement {
  id: string;
  type: ElementType;
  x: number;
  y: number;
  width: number;
  height: number;
  data: ElementData;
  z_index: number;
  is_deleted?: boolean;
}

export interface User {
  id: string;
  org_id: string;
  app_id: string;
  is_platform_admin: boolean;
  roles: string[];
  username: string;
  email: string;
}

export interface Collaborator {
  user_id: string;
  username: string;
  email: string;
  role: "viewer" | "editor";
}

export interface Board {
  id: string;
  name: string;
  owner_id: string;
  owner_username: string;
  share_token: string;
  public_access: "none" | "viewer" | "editor";
  role: "owner" | "editor" | "viewer";
  created_at: string;
  updated_at: string;
}

export interface BoardDetail extends Board {
  elements: BoardElement[];
  collaborators: Collaborator[];
}

export interface PresenceUser {
  client_id: string;
  username: string;
  role: string;
  color: string;
}

export interface RemoteCursor {
  client_id: string;
  username: string;
  color: string;
  x: number;
  y: number;
  lastSeen: number;
}
