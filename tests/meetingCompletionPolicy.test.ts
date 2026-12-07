import {describe,expect,it} from 'vitest';
import {allowEarlyMeetingCompletion} from '../server/helpers/meetingCompletionPolicy.js';

describe('Completar reuniones anticipadamente durante pruebas',()=>{
  it('solo permite la excepción cuando se activa en desarrollo o test',()=>{
    expect(allowEarlyMeetingCompletion('development',true)).toBe(true);
    expect(allowEarlyMeetingCompletion('test',true)).toBe(true);
    expect(allowEarlyMeetingCompletion('development',false)).toBe(false);
    expect(allowEarlyMeetingCompletion('production',true)).toBe(false);
  });
});
