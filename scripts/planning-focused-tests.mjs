// Isolated local database lets these integration checks run without colliding with the general suite.
import 'dotenv/config';
import {Pool} from 'pg';
import {spawn} from 'node:child_process';
const source=new URL(process.env.DATABASE_URL);
if(!['localhost','127.0.0.1'].includes(source.hostname))throw Error('Local PostgreSQL required');
const base='panhouse_planning_check_'+Date.now(),name=base+'_test';
if(!/^panhouse_planning_check_\d+_test$/.test(name))throw Error('Invalid isolated database');
const admin=new Pool({connectionString:source.toString()});await admin.query(`CREATE DATABASE "${name}"`);await admin.end();
source.pathname='/'+base;
const args=process.argv.slice(2);
const files=args.length?args:['tests/projectPlanning.test.ts','tests/projectPlanning.integration.test.ts','tests/projectGuide.test.ts','tests/editorialReview.test.ts','tests/edicionSla.test.ts','tests/correccionSla.test.ts','tests/performance.test.ts','tests/authorPortal.test.ts','tests/validaciones.test.ts','tests/admin.test.ts','frontend/src/proyectos/projectGuide.test.tsx'];
const child=spawn(process.execPath,['node_modules/vitest/vitest.mjs','run',...files],{cwd:process.env.PANHOUSE_CHECK_CWD??process.cwd(),stdio:'inherit',env:{...process.env,DATABASE_URL:source.toString()}});
process.exitCode=await new Promise((resolve,reject)=>{child.on('error',reject);child.on('exit',code=>resolve(code??1));});
