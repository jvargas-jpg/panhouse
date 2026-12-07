import {env} from '../config/env.js';

export function allowEarlyMeetingCompletion(environment:string=env.NODE_ENV,enabled:boolean=env.PANHOUSE_TEST_EARLY_MEETINGS){
  return environment!=='production'&&enabled;
}
