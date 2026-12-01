import { db } from "@/lib/db";
/** Resolve membership before any tenant-owned read or write. */
export async function requireWorkspaceMembership(userId:string,workspaceId:string) {
 const membership = await db.membership.findUnique({ where:{userId_workspaceId:{userId,workspaceId}}, select:{id:true,role:true,workspaceId:true} });
 if (!membership) throw new Error("WORKSPACE_ACCESS_DENIED");
 return membership;
}
export async function requireWorkspaceRole(userId:string,workspaceId:string,allowed:Array<"OWNER"|"ADMIN"|"BUILDER"|"VIEWER">) {
 const membership=await requireWorkspaceMembership(userId,workspaceId);
 if(!allowed.includes(membership.role)) throw new Error("INSUFFICIENT_WORKSPACE_ROLE");
 return membership;
}