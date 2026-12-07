import {integer,pgTable,text,timestamp,unique,uuid} from 'drizzle-orm/pg-core';
import {proyectos} from './proyectos.js';
import {users} from './users.js';
import type {EditorialAssetSlot} from '../../../shared/editorialAssets.js';
export const editorialAssets=pgTable('editorial_assets',{
 id:uuid('id').primaryKey().defaultRandom(),projectId:uuid('project_id').notNull().references(()=>proyectos.id,{onDelete:'cascade'}),
 slot:text('slot').$type<EditorialAssetSlot>().notNull(),chapterNumber:integer('chapter_number'),version:integer('version').notNull(),
 name:text('name').notNull(),mimeType:text('mime_type').notNull(),driveFileId:text('drive_file_id').notNull(),
 requestKey:uuid('request_key').notNull(),uploadedBy:uuid('uploaded_by').notNull().references(()=>users.id),createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
},t=>({request:unique('editorial_assets_request_unique').on(t.projectId,t.requestKey)}));
