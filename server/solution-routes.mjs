import { registerWeeklyView } from './weekly-view.mjs';
import { registerProjectLibrary } from './project-library.mjs';
import { timeline } from './client-timeline.mjs';
import { clientFor } from './store.mjs';
import { checkLine, todayKey } from './engagements.mjs';
import { clientWorkspace, editIntroduction, recordIntroduction, removeConnection, saveClientNote, saveConnection, savePerson } from './solution-clients.mjs';
import { deleteClient, deletedClients, restoreClient } from './clients.mjs';
import { projectGrid, projectWeek, saveBrief, saveStep } from './solution-projects.mjs';
import { addIntroduction, introductionTracker } from './intro-tracker.mjs';
import { clientEmails } from './client-emails.mjs';

export function registerSolutionRoutes(route,s,config) {
  registerProjectLibrary(route,s,config);
  const root='/api/clients/([\\w-]{1,80})';
  registerWeeklyView(route,s,config,root);
  route('GET','/api/projects',({actor,url})=>{
    checkLine(s,actor,'solutions');
    const today=todayKey(config.timeZone), asked=url.searchParams.get('month'), month=asked || today.slice(0,7);
    // Without a month this is "now", so this week's steps come too and Overview lists every step its Overdue steps card counts.
    return {month,projects:projectGrid(s,actor,month,null,asked?'':projectWeek(today))};
  });
  route('GET','/api/introductions',({actor})=>introductionTracker(s,actor,config));
  route('POST','/api/introductions',({actor,data})=>addIntroduction(s,actor,data,config));
  route('DELETE',root,({actor,ids,data})=>deleteClient(s,actor,ids[0],data));
  route('GET','/api/admin/deleted-clients',({actor})=>deletedClients(s,actor));
  route('POST','/api/admin/deleted-clients/([\\w-]{1,80})/restore',({actor,ids})=>restoreClient(s,actor,ids[0]));
  route('GET',root+'/timeline',({actor,ids,url})=>timeline(s,actor,ids[0],url.searchParams.get('before')));
  route('GET',root+'/emails',({actor,ids})=>clientEmails(s,actor,ids[0]));
  route('GET',root+'/workspace',({actor,ids})=>clientWorkspace(s,actor,ids[0]));
  route('GET',root+'/intake-review',({actor,ids})=>{
    clientFor(s,actor,ids[0]);
    const submission=s.get('SELECT id,version,answers FROM submissions WHERE client_id=? ORDER BY version DESC LIMIT 1',ids[0]);
    if(!submission) return {submission:null,checklist:[]};
    const row=s.get('SELECT checklist FROM intake_reviews WHERE client_id=? AND submission_id=?',ids[0],submission.id);
    return {submission:{...submission,answers:JSON.parse(submission.answers)},checklist:JSON.parse(row?.checklist||'[]')};
  });
  route('GET',root+'/project',({actor,ids,url})=>projectGrid(s,actor,url.searchParams.get('month') || todayKey(config.timeZone).slice(0,7),ids[0])[0]);
  route('PUT',root+'/project',({actor,ids,data})=>saveBrief(s,actor,ids[0],data));
  for (const [method,path,write] of [
    ['POST','introductions/activity',recordIntroduction],['PUT','introductions/activity',editIntroduction],['POST','notes',saveClientNote],['PUT','connections',saveConnection],
    ['PUT','people',savePerson],['PUT','milestones',saveStep],['DELETE','connections',removeConnection],
  ]) route(method,root+'/'+path,({actor,ids,data})=>{
    clientFor(s,actor,ids[0]);
    return write(s,actor,{...data,client_id:ids[0]},config);
  });
}
