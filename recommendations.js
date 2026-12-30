// Recommendations are independent of cookbook records, using the same family accounts.
export function createRecommendations({ db, getUser, avatar, openProfile }) {
  const $ = id => document.getElementById(id);
  const node = (tag, text, cls) => {
    const el = document.createElement(tag);
    if (text !== undefined) el.textContent = text;
    if (cls) el.className = cls;
    return el;
  };
  const check = result => { if (result.error) throw result.error; return result.data; };
  let posts = [], people = [], summary = new Map(), commentVotes = new Map();
  let selected = null, editing = null, replyTarget = null;
  let feedVersion = 0, detailVersion = 0, mutationBusy = false, loading = false;
  let hasMore = false, debounce;
  const name = id => people.find(p => p.user_id === id)?.display_name || (id ? 'Family member' : 'Former family member');
  const person = id => people.find(p => p.user_id === id) || { display_name: name(id) };
  const current = (id, version) => Boolean(getUser() && selected?.id === id && $('recViewer').open && detailVersion === version);
  const message = text => { $('recMessage').textContent = text; };
  function button(text, handler, cls = 'secondary') {
    const el = node('button', text, cls); el.type = 'button'; el.addEventListener('click', handler); return el;
  }
  function profileButton(id) {
    const el = id ? button(name(id), () => { $('recViewer').close(); openProfile(id); }, 'comment-name') : node('strong', name(id));
    return el;
  }
  function formatTime(value) {
    return new Date(value).toLocaleString(undefined, { year:'numeric', month:'numeric', day:'numeric', hour:'numeric', minute:'2-digit' });
  }
  function safeURL(value) {
    if (!value.trim()) return '';
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) throw new Error('Use a link starting with https:// or http://.');
    return url.href;
  }
  function controls() {
    for (const id of ['recUp','recDown','recPostComment','recCancelReply']) $(id).disabled = mutationBusy || !selected || loading;
    for (const el of $('recComments').querySelectorAll('button[data-mutation]')) el.disabled = mutationBusy || loading;
    for (const el of $('recComments').querySelectorAll('[data-comment-votes] button')) {
      el.disabled = mutationBusy || loading || !commentVotes.has(el.parentElement.dataset.commentVotes);
    }
    $('recEdit').disabled = mutationBusy;
    $('recDelete').disabled = mutationBusy;
    $('recNew').disabled = mutationBusy;
    $('recSave').disabled = mutationBusy;
    $('recEditorClose').disabled = mutationBusy;
    for (const el of $('recPostForm').elements) el.disabled = mutationBusy;
  }
  function smallCounts(row) {
    const el = node('div', undefined, 'recipe-card-stats');
    for (const [emoji,key,label] of [['👍','thumbs_up','Thumbs up'],['👎','thumbs_down','Thumbs down'],['💬','comments','Comments']]) {
      const item = node('span', `${emoji} ${row ? row[key] : '—'}`);
      item.setAttribute('aria-label', `${label}: ${row ? row[key] : 'unavailable'}`); el.append(item);
    }
    return el;
  }
  function renderFeed() {
    $('recGrid').replaceChildren();
    for (const post of posts) {
      const card = node('article', undefined, 'card rec-card');
      const author = node('div', undefined, 'rec-author'); author.append(avatar(person(post.owner_id)), profileButton(post.owner_id));
      const footer = node('div', undefined, 'recipe-card-footer');
      footer.append(button('View recommendation', () => openPost(post), ''), smallCounts(summary.get(post.id)));
      card.append(node('span',post.category,'tag'),node('h2',post.title),author,node('p',post.body.length > 180 ? post.body.slice(0,180)+'…' : post.body,'rec-excerpt'),footer);
      $('recGrid').append(card);
    }
    $('recEmpty').textContent = posts.length ? '' : 'No recommendations yet. Share something you think the family will love.';
    $('recMore').hidden = !hasMore;
  }
  async function updateSummaries(ids) {
    if (!ids.length || !getUser()) return;
    const account = getUser().id;
    const rows = check(await db.rpc('recommendation_summary',{p_ids:ids}));
    if (getUser()?.id !== account) return;
    for (const row of rows) summary.set(row.recommendation_id,row);
  }
  async function loadFeed(append = false) {
    if (!getUser()) return;
    const version = ++feedVersion, account = getUser().id;
    const offset = append ? posts.length : 0;
    $('recMore').disabled = true;
    $('recStatus').textContent = 'Loading recommendations…';
    try {
      let query = db.from('recommendations').select('*').order('created_at',{ascending:false}).order('id',{ascending:false});
      const search = $('recSearch').value.trim();
      if (search) query = query.ilike('title', `%${search.replace(/[\\%_]/g,'\\$&')}%`);
      if ($('recFilter').value) query = query.eq('category',$('recFilter').value);
      const [result, profileResult] = await Promise.all([query.range(offset,offset+49),db.from('profiles').select('*')]);
      if (version !== feedVersion || getUser()?.id !== account) return;
      const rows = check(result); people = check(profileResult);
      posts = append ? [...posts,...rows.filter(row => !posts.some(p => p.id === row.id))] : rows;
      hasMore = rows.length === 50;
      renderFeed();
      await updateSummaries(rows.map(row => row.id));
      if (version !== feedVersion || getUser()?.id !== account) return;
      renderFeed(); $('recStatus').textContent = '';
    } catch(error) {
      if (version === feedVersion && getUser()?.id === account) $('recStatus').textContent = `Could not load recommendations: ${error.message}. Use Reload to retry.`;
    } finally { if (version === feedVersion) $('recMore').disabled = false; }
  }
  function paintPostVote() {
    const row = summary.get(selected?.id);
    for (const [id,value,key,emoji] of [['recUp',1,'thumbs_up','👍'],['recDown',-1,'thumbs_down','👎']]) {
      $(id).textContent = `${emoji} ${row ? row[key] : '—'}`;
      $(id).setAttribute('aria-pressed',String(Number(row?.my_vote)===value));
      $(id).setAttribute('aria-label',`${value===1?'Thumbs up':'Thumbs down'} recommendation: ${row ? row[key] : 'unavailable'}`);
    }
  }
  async function openPost(post) {
    selected = post; replyTarget = null; detailVersion++;
    $('recTitle').textContent = post.title;
    $('recMeta').textContent = `${post.category} · ${formatTime(post.created_at)}`;
    $('recOwner').replaceChildren(avatar(person(post.owner_id)),profileButton(post.owner_id));
    $('recBody').textContent = post.body;
    $('recLink').replaceChildren();
    try {
      const href = safeURL(post.url || '');
      if (href) { const link=node('a','Open recommendation link');link.href=href;link.target='_blank';link.rel='noopener noreferrer';$('recLink').append(link); }
    } catch { /* Invalid stored links are never made clickable. */ }
    $('recEdit').hidden = post.owner_id !== getUser()?.id;
    $('recDelete').hidden = post.owner_id !== getUser()?.id;
    resetReply(true); message('');
    if (!$('recViewer').open) $('recViewer').showModal();
    await loadDetail();
  }
  async function loadDetail() {
    if (!selected || !getUser() || !$('recViewer').open) return;
    const id = selected.id, version = ++detailVersion;
    loading = true; controls();
    $('recComposerHome').append($('recCommentForm'));
    $('recComments').replaceChildren(); commentVotes.clear();
    message('Loading discussion…');
    try {
      const [,profilesResult] = await Promise.all([updateSummaries([id]),db.from('profiles').select('*')]);
      if (!current(id,version)) return;
      people = check(profilesResult); paintPostVote(); renderFeed();
      await loadThread(null,$('recComments'),id,version,0);
      if (current(id,version)) message('');
    } catch(error) { if (current(id,version)) message(`Could not load discussion: ${error.message}. Close and reopen to retry.`); }
    finally { if (current(id,version)) { loading=false; controls(); } }
  }
  function resetReply(clear = true) {
    replyTarget = null; $('recReplyNotice').hidden=true;
    $('recComposerHome').append($('recCommentForm'));
    $('recPostComment').textContent='Post comment';
    if (clear) $('recCommentBody').value='';
  }
  function beginReply(comment,mount) {
    if (mutationBusy || loading) return;
    if ($('recCommentBody').value.trim() && replyTarget?.id !== comment.id && !confirm('Replace your current draft with a reply?')) return;
    if (replyTarget?.id !== comment.id) $('recCommentBody').value='';
    replyTarget={id:comment.id};
    $('recReplyName').textContent=`Replying to ${name(comment.author_id)}`;
    $('recReplyNotice').hidden=false; $('recPostComment').textContent='Post reply';
    mount.append($('recCommentForm')); $('recCommentBody').focus();
  }
  function paintCommentVote(el) {
    const row=commentVotes.get(el.dataset.commentVotes);
    for (const b of el.querySelectorAll('button')) {
      const value=Number(b.dataset.value), label=value===1?'Thumbs up':'Thumbs down';
      b.textContent=`${value===1?'👍':'👎'} ${row ? (value===1?row.thumbs_up:row.thumbs_down) : '—'}`;
      b.setAttribute('aria-pressed',String(Number(row?.my_vote)===value));
      b.setAttribute('aria-label',`${label} on comment: ${row ? (value===1?row.thumbs_up:row.thumbs_down) : 'unavailable'}`);
      b.disabled=mutationBusy || loading || !row;
    }
  }
  async function fetchCommentVotes(ids,id,version) {
    if (!ids.length) return;
    try {
      const rows=check(await db.rpc('recommendation_comment_summary',{p_ids:ids}));
      if (!current(id,version)) return;
      for (const row of rows) commentVotes.set(row.comment_id,row);
    } catch { if (current(id,version)) for (const key of ids) commentVotes.delete(key); }
  }
  function commentNode(comment,id,version,depth) {
    const thread=node('section',undefined,depth?'rec-nested':'rec-thread');
    const row=node('article',undefined,'comment');
    const content=node('div',undefined,'comment-content');
    const time=node('time',formatTime(comment.created_at),'muted');time.dateTime=comment.created_at;
    content.append(profileButton(comment.author_id),time,node('p',comment.body,'text'));
    const actions=node('div',undefined,'row');
    const reply=button('Reply',()=>beginReply(comment,content));reply.dataset.mutation='true';actions.append(reply);
    if (comment.author_id===getUser()?.id) {
      const remove=button('Delete my comment',()=>deleteComment(comment,id,version));remove.dataset.mutation='true';actions.append(remove);
    }
    const votes=node('div',undefined,'comment-votes');votes.dataset.commentVotes=comment.id;
    for (const value of [1,-1]) { const b=button('',()=>vote('recommendation_comment_votes',comment.id,value,id,version));b.dataset.value=String(value);votes.append(b); }
    paintCommentVote(votes);
    const footer=node('div',undefined,'comment-footer');footer.append(actions,votes);content.append(footer);
    row.append(avatar(person(comment.author_id)),content);
    const children=node('div',undefined,'rec-replies');children.hidden=true;
    thread.append(row,children);
    if (replyTarget?.id===comment.id) content.append($('recCommentForm'));
    // Fetch only after insertion so stale threads can be abandoned safely.
    queueMicrotask(()=>{if(current(id,version)&&children.isConnected)loadThread(comment.id,children,id,version,depth+1).catch(()=>{});});
    return thread;
  }
  async function loadThread(parent,container,id,version,depth) {
    let offset=0, fetching=false;
    const list=node('div'), more=button('Loading…',next);
    container.append(list,more);
    async function next() {
      if(fetching || !current(id,version))return;
      fetching=true;more.disabled=true;
      try {
        let query=db.from('recommendation_comments').select('*').eq('recommendation_id',id);
        query=parent?query.eq('parent_id',parent):query.is('parent_id',null);
        const rows=check(await query.order('created_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+49));
        if(!current(id,version)||!container.isConnected)return;
        await fetchCommentVotes(rows.map(c=>c.id),id,version);
        if(!current(id,version)||!container.isConnected)return;
        const page=node('div');for(const comment of rows.slice().reverse())page.append(commentNode(comment,id,version,depth));
        list.prepend(page); offset+=rows.length;
        container.hidden=Boolean(parent && !offset);
        if(!parent && !offset)list.append(node('p','No comments yet. Start the conversation.','muted'));
        more.hidden=rows.length<50;more.textContent=parent?'Show older replies':'Show older comments';
      }catch(error){
        if(current(id,version)){container.hidden=false;more.textContent='Retry loading comments';more.title=error.message;}
        if(!parent)throw error;
      }finally{fetching=false;more.disabled=false;controls();}
    }
    await next();
  }
  async function vote(table,target,value,id,version) {
    const comment = table==='recommendation_comment_votes';
    const row = comment ? commentVotes.get(target) : summary.get(target);
    if(mutationBusy||loading||!row||!current(id,version))return;
    mutationBusy=true;controls();
    const column=comment?'comment_id':'recommendation_id',account=getUser().id;
    try {
      if(Number(row.my_vote)===value)check(await db.from(table).delete().eq(column,target).eq('user_id',account));
      else check(await db.from(table).upsert({[column]:target,user_id:account,value},{onConflict:`${column},user_id`}));
      if(!current(id,version))return;
      if(comment){
        await fetchCommentVotes([target],id,version);
        if(!current(id,version))return;
        for(const el of $('recComments').querySelectorAll('[data-comment-votes]'))paintCommentVote(el);
        message(commentVotes.has(target)?'Vote saved.':'Vote saved; reopen the post to reload its count.');
      }else{await updateSummaries([id]);if(current(id,version)){paintPostVote();renderFeed();message('Vote saved.');}}
    }catch(error){if(current(id,version))message(`Could not save vote: ${error.message}`);}
    finally{mutationBusy=false;controls();}
  }
  async function postComment(event) {
    event.preventDefault();if(mutationBusy||loading||!selected||!getUser())return;
    const body=$('recCommentBody').value.trim();if(!body){message('Write a comment first.');return;}
    if(body.length>2000){message('Please keep your comment under 2,000 characters.');return;}
    const id=selected.id,version=detailVersion,parent=replyTarget?.id||null;
    mutationBusy=true;controls();
    try{
      check(await db.from('recommendation_comments').insert({recommendation_id:id,parent_id:parent,body}));
      await updateSummaries([id]);
      if(current(id,version)){resetReply(true);await loadDetail();if(current(id,detailVersion))message(parent?'Reply posted.':'Comment posted.');}
      if(getUser())renderFeed();
    }catch(error){if(current(id,version))message(`Could not post comment: ${error.message}`);}
    finally{mutationBusy=false;controls();}
  }
  async function deleteComment(comment,id,version) {
    if(mutationBusy||loading||!current(id,version)||!confirm('Delete your comment? Its replies will remain as separate comments.'))return;
    if($('recCommentBody').value.trim()&&!confirm('This will also discard your unfinished comment draft. Continue?'))return;
    mutationBusy=true;controls();
    try{
      check(await db.from('recommendation_comments').delete().eq('id',comment.id).eq('author_id',getUser().id).select().single());
      await updateSummaries([id]);
      if(current(id,version)){resetReply(true);await loadDetail();}
      if(getUser())renderFeed();
    }catch(error){if(current(id,version))message(`Could not delete comment: ${error.message}`);}
    finally{mutationBusy=false;controls();}
  }
  function editPost(post=null) {
    if(mutationBusy||!getUser())return;
    editing=post;$('recPostForm').reset();
    for(const field of ['title','body','category','url'])$('recPostForm').elements.namedItem(field).value=post?.[field]||(field==='category'?'Other':'');
    $('recEditorTitle').textContent=post?'Edit recommendation':'Share a recommendation';
    $('recFormMessage').textContent='';$('recViewer').close();$('recEditor').showModal();
  }
  async function savePost(event) {
    event.preventDefault();if(mutationBusy||!getUser())return;
    const data=new FormData($('recPostForm'));
    const payload={title:String(data.get('title')).trim(),body:String(data.get('body')).trim(),category:String(data.get('category')),url:''};
    if(!payload.title||!payload.body){$('recFormMessage').textContent='Add a title and tell your family why you recommend it.';return;}
    try{payload.url=safeURL(String(data.get('url')||''));}catch(error){$('recFormMessage').textContent=error.message;return;}
    const account=getUser().id;mutationBusy=true;controls();
    try{
      const query=editing?db.from('recommendations').update(payload).eq('id',editing.id).eq('owner_id',account):db.from('recommendations').insert(payload);
      const saved=check(await query.select().single());
      if(getUser()?.id!==account)return;
      $('recEditor').close();await loadFeed(false);if(getUser()?.id===account)await openPost(saved);
    }catch(error){if(getUser()?.id===account)$('recFormMessage').textContent=`Could not save recommendation: ${error.message}`;}
    finally{mutationBusy=false;controls();}
  }
  async function deletePost() {
    if(mutationBusy||!selected||!getUser()||!confirm(`Delete "${selected.title}" and all its comments and votes?`))return;
    const id=selected.id,account=getUser().id;mutationBusy=true;controls();
    try{
      check(await db.from('recommendations').delete().eq('id',id).eq('owner_id',account).select().single());
      if(getUser()?.id!==account)return;
      $('recViewer').close();selected=null;summary.delete(id);await loadFeed(false);
    }catch(error){message(`Could not delete recommendation: ${error.message}`);}
    finally{mutationBusy=false;controls();}
  }
  $('recNew').addEventListener('click',()=>editPost());
  $('recEdit').addEventListener('click',()=>editPost(selected));
  $('recDelete').addEventListener('click',deletePost);
  $('recClose').addEventListener('click',()=>$('recViewer').close());
  $('recEditorClose').addEventListener('click',()=>$('recEditor').close());
  $('recEditor').addEventListener('cancel',event=>{if(mutationBusy)event.preventDefault();});
  $('recViewer').addEventListener('close',()=>{detailVersion++;loading=false;});
  $('recUp').addEventListener('click',()=>{if(selected)vote('recommendation_votes',selected.id,1,selected.id,detailVersion);});
  $('recDown').addEventListener('click',()=>{if(selected)vote('recommendation_votes',selected.id,-1,selected.id,detailVersion);});
  $('recCancelReply').addEventListener('click',()=>resetReply(true));
  $('recCommentForm').addEventListener('submit',postComment);
  $('recPostForm').addEventListener('submit',savePost);
  $('recReload').addEventListener('click',()=>loadFeed(false));
  $('recMore').addEventListener('click',()=>loadFeed(true));
  $('recFilter').addEventListener('change',()=>loadFeed(false));
  $('recSearch').addEventListener('input',()=>{clearTimeout(debounce);debounce=setTimeout(()=>loadFeed(false),300);});
  return {
    show(){if(getUser())loadFeed(false);},
    reset(){
      feedVersion++;detailVersion++;clearTimeout(debounce);posts=[];people=[];summary.clear();commentVotes.clear();selected=null;editing=null;replyTarget=null;
      $('recViewer').close();$('recEditor').close();$('recComposerHome').append($('recCommentForm'));
      $('recComments').replaceChildren();$('recGrid').replaceChildren();$('recCommentBody').value='';$('recPostForm').reset();
      $('recommendationsSection').hidden=true;message('');
    }
  };
}
