import {Prisma} from "@prisma/client";import {db} from "@/lib/db";
export async function writeAuditEvent(input:{workspaceId:string;actorUserId?:string;action:string;resourceType:string;resourceId?:string;metadata?:Record<string,unknown>}){
 return db.auditLog.create({data:{workspaceId:input.workspaceId,actorUserId:input.actorUserId,action:input.action,resourceType:input.resourceType,resourceId:input.resourceId,metadata:input.metadata as Prisma.InputJsonValue|undefined}});
}