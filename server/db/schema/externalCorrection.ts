import {jsonb,pgTable,text,timestamp,uuid} from 'drizzle-orm/pg-core';
import {contratosCorreccion} from './contratosCorreccion.js';
import {proyectos} from './proyectos.js';
import type {CorrectionContractSnapshot,CorrectionStoredFile,CorrectionFileSlot} from '../../../shared/correctionContract.js';
export const externalCorrectionContracts=pgTable('external_correction_contracts',{
 contractId:uuid('contract_id').primaryKey().references(()=>contratosCorreccion.id,{onDelete:'cascade'}),
 projectId:uuid('project_id').notNull().references(()=>proyectos.id,{onDelete:'cascade'}),
 requestKey:uuid('request_key').notNull().unique(),linkNonce:text('link_nonce').notNull(),
 snapshot:jsonb('snapshot').$type<CorrectionContractSnapshot>().notNull(),
 source:jsonb('source').$type<CorrectionStoredFile>(),
 files:jsonb('files').$type<Partial<Record<CorrectionFileSlot,CorrectionStoredFile>>>().notNull().default({}),
 hrConfirmedAt:timestamp('hr_confirmed_at',{withTimezone:true}),completedAt:timestamp('completed_at',{withTimezone:true}),
 createdAt:timestamp('created_at',{withTimezone:true}).notNull().defaultNow(),
});
