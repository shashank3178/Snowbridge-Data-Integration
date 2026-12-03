import {beforeEach,describe,expect,it,vi} from "vitest";
vi.mock("@/lib/db",()=>({db:{membership:{findUnique:vi.fn()}}}));
import {db} from "@/lib/db";
import {requireWorkspaceMembership,requireWorkspaceRole} from "@/lib/tenant";
const findUnique=vi.mocked(db.membership.findUnique);
describe("workspace authorization",()=>{
 beforeEach(()=>findUnique.mockReset());
 it("returns the membership for the requested user and workspace",async()=>{
  findUnique.mockResolvedValue({id:"membership-1",role:"BUILDER",workspaceId:"workspace-1"} as never);
  await expect(requireWorkspaceMembership("user-1","workspace-1")).resolves.toMatchObject({role:"BUILDER",workspaceId:"workspace-1"});
  expect(findUnique).toHaveBeenCalledWith({where:{userId_workspaceId:{userId:"user-1",workspaceId:"workspace-1"}},select:{id:true,role:true,workspaceId:true}});
 });
 it("rejects a user without membership",async()=>{
  findUnique.mockResolvedValue(null);
  await expect(requireWorkspaceMembership("user-1","other-workspace")).rejects.toThrow("WORKSPACE_ACCESS_DENIED");
 });
 it("enforces role requirements",async()=>{
  findUnique.mockResolvedValue({id:"membership-1",role:"VIEWER",workspaceId:"workspace-1"} as never);
  await expect(requireWorkspaceRole("user-1","workspace-1",["OWNER","ADMIN","BUILDER"])).rejects.toThrow("INSUFFICIENT_WORKSPACE_ROLE");
 });
});