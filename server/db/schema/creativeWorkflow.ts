import {customType,jsonb,pgTable,text,timestamp,uuid,unique,index,check,integer} from 'drizzle-orm/pg-core';
import {sql} from 'drizzle-orm';
import {creativeMeetingForms} from './creativeMeetings.js';
import {users} from './users.js';
import {fichaDisenoPropuestas} from './trazabilidad.js';
import type {CreativeWorkflowData} from '../../../shared/creativeWorkflow.js';
const binary=customType<{data:Buffer;driverData:Buffer}>({dataType:()=> 'bytea'});
export const creativeWorkflows=pgTable('creative_workflows',{
 requestId:uuid('request_id').primaryKey().references(()=>creativeMeetingForms.requestId,{onDelete:'cascade'}),
 data:jsonb('data').$type<CreativeWorkflowData>().notNull(),
 updatedAt:timestamp('updated_at',{withTimezone:true}).notNull().defaultNow(),
});
export const creativeWorkflowFiles=pgTable('creative_workflow_files',{
 id:uuid('id').primaryKey().defaultRandom(),requestId:uuid('request_id').notNull().references(()=>creativeWorkflows.requestId,{onDelete:'cascade'}),
 uploadedById:uuid('uploaded_by_id').notNull().references(()=>users.id),uploadKey:uuid('upload_key').notNull(),
 kind:text('kind').$type<'brief'|'signed_brief'|'cover'>().notNull(),proposalId:uuid('proposal_id').references(()=>fichaDisenoPropuestas.id,{onDelete:'cascade'}),
 name:text('name').notNull(),mimeType:text('mime_type').notNull(),size:integer('size').notNull(),content:binary('content').notNull(),driveUrl:text('drive_url'),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({upload:unique('creative_workflow_upload_unique').on(t.requestId,t.uploadKey),request:index('creative_workflow_file_request_idx').on(t.requestId),size:check('creative_workflow_file_size',sql`${t.size}>0 AND ${t.size}<=20971520 AND octet_length(${t.content})=${t.size}`),kind:check('creative_workflow_file_kind',sql`${t.kind} IN ('brief','signed_brief','cover')`)}));
