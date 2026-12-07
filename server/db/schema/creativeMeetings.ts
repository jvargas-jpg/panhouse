import {check,customType,index,integer,jsonb,pgTable,text,timestamp,unique,uuid} from 'drizzle-orm/pg-core';
import {sql} from 'drizzle-orm';
import {solicitudesArea} from './operacionEspecialista.js';
import {proyectos} from './proyectos.js';
import {users} from './users.js';
import type {CreativeMeetingData} from '../../../shared/creativeMeeting.js';
const binary=customType<{data:Buffer;driverData:Buffer}>({dataType:()=> 'bytea'});
export const creativeMeetingForms=pgTable('creative_meeting_forms',{
 requestId:uuid('request_id').primaryKey().references(()=>solicitudesArea.id,{onDelete:'cascade'}),
 projectId:uuid('project_id').notNull().references(()=>proyectos.id,{onDelete:'cascade'}),
 data:jsonb('data').$type<CreativeMeetingData>().notNull(),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({project:index('creative_meeting_forms_project_idx').on(t.projectId)}));
export const creativeMeetingFiles=pgTable('creative_meeting_files',{
 id:uuid('id').primaryKey().defaultRandom(),requestId:uuid('request_id').notNull().references(()=>creativeMeetingForms.requestId,{onDelete:'cascade'}),
 uploadedById:uuid('uploaded_by_id').notNull().references(()=>users.id),kind:text('kind').$type<'reference'|'brand_manual'>().notNull(),
 name:text('name').notNull(),mimeType:text('mime_type').notNull(),size:integer('size').notNull(),content:binary('content').notNull(),
 uploadKey:uuid('upload_key').notNull(),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({upload:unique('creative_meeting_files_upload_unique').on(t.requestId,t.uploadKey),request:index('creative_meeting_files_request_idx').on(t.requestId),
 size:check('creative_meeting_files_size_check',sql`${t.size}>0 AND ${t.size}<=20971520 AND octet_length(${t.content})=${t.size}`),
 kind:check('creative_meeting_files_kind_check',sql`${t.kind} IN ('reference','brand_manual')`)}));
