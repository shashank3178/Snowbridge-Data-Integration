import { Worker } from "bullmq";
import IORedis from "ioredis";
const connection=new IORedis(process.env.REDIS_URL??"redis://localhost:6379",{maxRetriesPerRequest:null});
const worker=new Worker("pipeline-runs",async job=>{
 const {pipelineId,workspaceId}=job.data as {pipelineId:string;workspaceId:string};
 if(!pipelineId||!workspaceId)throw new Error("INVALID_PIPELINE_JOB");
 console.info("Accepted pipeline execution",{pipelineId,workspaceId,jobId:job.id});
 return {accepted:true,pipelineId,workspaceId};
},{connection,concurrency:5});
worker.on("failed",(job,error)=>console.error("Pipeline job failed",job?.id,error));
console.info("Snowbridge pipeline worker started");