export function createCalendar({ db, getUser, openProfile }) {
  const $ = id => document.getElementById(id);
  const node = (tag, text, cls) => { const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e; };
  const check = result => { if(result.error)throw result.error;return result.data; };
  const button = (text, action, cls='secondary') => { const b=node('button',text,cls);b.type='button';b.addEventListener('click',action);return b; };
  const iso = date => `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`;
  const fromISO = value => { const [y,m,d]=value.split('-').map(Number);return new Date(y,m-1,d,12); };
  const longDate = value => fromISO(value).toLocaleDateString(undefined,{weekday:'long',year:'numeric',month:'long',day:'numeric'});
  const timeLabel = value => {
    if(!value)return 'All day';
    const [h,m]=value.split(':').map(Number);return new Date(2000,0,1,h,m).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
  };
  let month=new Date(new Date().getFullYear(),new Date().getMonth(),1);
  let events=[],people=[],selected=null,editing=null,day=null,version=0,busy=false,loading=false;
  const name=id=>people.find(p=>p.user_id===id)?.display_name||(id?'Family member':'Former family member');
  function controls(){
    for(const id of ['calPrev','calNext','calToday','calReload'])$(id).disabled=loading||busy;
    for(const id of ['calAdd','calSave','calEditorClose','calEdit','calDelete','calDayAdd'])$(id).disabled=busy;
    for(const e of $('calEventForm').elements)e.disabled=busy;
  }
  function render(){
    $('calMonth').textContent=month.toLocaleDateString(undefined,{month:'long',year:'numeric'});
    $('calGrid').setAttribute('aria-label',$('calMonth').textContent);
    $('calGrid').replaceChildren();
    const today=iso(new Date()),year=month.getFullYear(),index=month.getMonth();
    const first=new Date(year,index,1).getDay(),length=new Date(year,index+1,0).getDate();
    const slots=Math.ceil((first+length)/7)*7;
    for(let i=0;i<slots;i++){
      const cell=node('div',undefined,'cal-cell');
      if(i<first||i>=first+length){cell.classList.add('cal-empty');cell.setAttribute('aria-hidden','true');$('calGrid').append(cell);continue;}
      const number=i-first+1,date=iso(new Date(year,index,number));
      cell.dataset.date=date;
      if(date===today)cell.classList.add('cal-today');
      const dateButton=button(String(number),()=>openDay(date),'cal-date');
      dateButton.setAttribute('aria-label',`View or add events for ${longDate(date)}`);
      if(date===today)dateButton.setAttribute('aria-current','date');
      cell.append(dateButton);
      const daily=events.filter(event=>event.event_date===date);
      for(const event of daily.slice(0,3)){
        const chip=button(`${event.event_time?timeLabel(event.event_time)+' · ':''}${event.title}`,()=>openEvent(event),'cal-event-chip');
        chip.title=`${event.title} — ${timeLabel(event.event_time)}`;
        cell.append(chip);
      }
      if(daily.length>3)cell.append(button(`+${daily.length-3} more`,()=>openDay(date),'cal-more'));
      $('calGrid').append(cell);
    }
    $('calEmpty').textContent=events.length?'':'No events this month. Add something for the family.';
  }
  async function loadMonth(){
    if(!getUser())return;
    const token=++version,account=getUser().id;
    const begin=iso(month),end=iso(new Date(month.getFullYear(),month.getMonth()+1,1));
    loading=true;controls();events=[];render();$('calStatus').textContent='Loading events…';
    try{
      // Page through the whole month so a busy calendar never silently drops events.
      const all=[];let offset=0;
      while(true){
        const rows=check(await db.from('family_events').select('*').gte('event_date',begin).lt('event_date',end)
          .order('event_date').order('event_time',{ascending:true,nullsFirst:true}).order('id').range(offset,offset+499));
        if(token!==version||getUser()?.id!==account)return;
        all.push(...rows);if(rows.length<500)break;offset+=rows.length;
      }
      const profileRows=check(await db.from('profiles').select('*'));
      if(token!==version||getUser()?.id!==account)return;
      events=all;people=profileRows;render();$('calStatus').textContent='';
      if($('calDayViewer').open&&day)renderDay();
    }catch(error){if(token===version&&getUser()?.id===account){$('calEmpty').textContent='';$('calStatus').textContent=`Could not load events: ${error.message}. Use Reload to retry.`;}}
    finally{if(token===version){loading=false;controls();}}
  }
  function renderDay(){
    $('calDayTitle').textContent=longDate(day);$('calDayEvents').replaceChildren();
    const daily=events.filter(event=>event.event_date===day);
    if(!daily.length)$('calDayEvents').append(node('p','Nothing planned yet.','muted'));
    for(const event of daily){
      const row=node('article',undefined,'cal-day-event');
      row.append(node('p',timeLabel(event.event_time),'muted'),button(event.title,()=>openEvent(event),'cal-day-title'),node('p',`Added by ${name(event.owner_id)}`,'muted'));
      $('calDayEvents').append(row);
    }
  }
  function openDay(date){
    if(!getUser())return;
    day=date;renderDay();$('calDayViewer').showModal();
  }
  function openEvent(event){
    if(!getUser())return;
    selected=event;$('calDayViewer').close();
    $('calEventTitle').textContent=event.title;
    $('calEventWhen').textContent=`${longDate(event.event_date)} · ${timeLabel(event.event_time)}`;
    $('calEventWhere').textContent=event.location;
    $('calEventWhere').hidden=!event.location;
    $('calEventNotes').textContent=event.notes;$('calEventNotes').hidden=!event.notes;
    $('calEventOwner').replaceChildren();
    if(event.owner_id)$('calEventOwner').append(button(`Added by ${name(event.owner_id)}`,()=>{$('calEventViewer').close();openProfile(event.owner_id);},'comment-name'));
    else $('calEventOwner').textContent='Added by Former family member';
    $('calEdit').hidden=event.owner_id!==getUser().id;$('calDelete').hidden=event.owner_id!==getUser().id;
    $('calEventMessage').textContent='';controls();$('calEventViewer').showModal();
  }
  function openEditor(event=null,date=null){
    if(!getUser()||busy)return;
    editing=event;$('calEventForm').reset();
    const fields=$('calEventForm').elements;
    fields.namedItem('title').value=event?.title||'';
    fields.namedItem('event_date').value=event?.event_date||date||iso(new Date());
    fields.namedItem('event_time').value=event?.event_time?.slice(0,5)||'';
    fields.namedItem('location').value=event?.location||'';fields.namedItem('notes').value=event?.notes||'';
    $('calEditorTitle').textContent=event?'Edit event':'Add a family event';$('calFormMessage').textContent='';
    $('calEventViewer').close();$('calDayViewer').close();$('calEditor').showModal();
  }
  async function saveEvent(event){
    event.preventDefault();if(busy||!getUser())return;
    const data=new FormData($('calEventForm'));
    const payload={title:String(data.get('title')||'').trim(),event_date:String(data.get('event_date')||''),event_time:String(data.get('event_time')||'')||null,location:String(data.get('location')||'').trim(),notes:String(data.get('notes')||'').trim()};
    if(!payload.title||!/^\d{4}-\d{2}-\d{2}$/.test(payload.event_date)||iso(fromISO(payload.event_date))!==payload.event_date){$('calFormMessage').textContent='Enter an event name and a valid date.';return;}
    const account=getUser().id;busy=true;controls();$('calFormMessage').textContent='Saving…';
    try{
      const query=editing?db.from('family_events').update(payload).eq('id',editing.id).eq('owner_id',account):db.from('family_events').insert(payload);
      const saved=check(await query.select().single());
      if(getUser()?.id!==account)return;
      const date=fromISO(saved.event_date);month=new Date(date.getFullYear(),date.getMonth(),1);
      $('calEditor').close();await loadMonth();
      if(getUser()?.id===account){openEvent(saved);$('calStatus').textContent='Event saved.';}
    }catch(error){if(getUser()?.id===account)$('calFormMessage').textContent=`Could not save event: ${error.message}`;}
    finally{busy=false;controls();}
  }
  async function deleteEvent(){
    if(busy||!getUser()||!selected||!confirm(`Delete "${selected.title}"?`))return;
    const id=selected.id,account=getUser().id;busy=true;controls();
    try{
      check(await db.from('family_events').delete().eq('id',id).eq('owner_id',account).select().single());
      if(getUser()?.id!==account)return;
      $('calEventViewer').close();selected=null;await loadMonth();if(getUser()?.id===account)$('calStatus').textContent='Event deleted.';
    }catch(error){if(getUser()?.id===account)$('calEventMessage').textContent=`Could not delete event: ${error.message}`;}
    finally{busy=false;controls();}
  }
  function changeMonth(delta){if(busy||loading)return;month=new Date(month.getFullYear(),month.getMonth()+delta,1);loadMonth();}
  $('calPrev').addEventListener('click',()=>changeMonth(-1));$('calNext').addEventListener('click',()=>changeMonth(1));
  $('calToday').addEventListener('click',()=>{const now=new Date();month=new Date(now.getFullYear(),now.getMonth(),1);loadMonth();});
  $('calReload').addEventListener('click',loadMonth);
  $('calAdd').addEventListener('click',()=>openEditor());$('calDayAdd').addEventListener('click',()=>openEditor(null,day));
  $('calDayClose').addEventListener('click',()=>$('calDayViewer').close());$('calEventClose').addEventListener('click',()=>$('calEventViewer').close());
  $('calEditorClose').addEventListener('click',()=>$('calEditor').close());
  $('calEditor').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
  $('calEdit').addEventListener('click',()=>openEditor(selected));$('calDelete').addEventListener('click',deleteEvent);
  $('calEventForm').addEventListener('submit',saveEvent);
  return {
    show(){const now=new Date();month=new Date(now.getFullYear(),now.getMonth(),1);loadMonth();},
    reset(){version++;events=[];people=[];selected=null;editing=null;day=null;loading=false;
      for(const id of ['calEditor','calDayViewer','calEventViewer'])$(id).close();
      for(const id of ['calGrid','calDayEvents','calEventOwner'])$(id).replaceChildren();
      $('calEventTitle').textContent='';$('calEventNotes').textContent='';$('calEventWhere').textContent='';$('calEventForm').reset();$('calendarSection').hidden=true;
    }
  };
}
