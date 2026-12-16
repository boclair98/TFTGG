// Shared by offline training, held-out evaluation and the renderer. IDs index
// the local set's counts only; no champion, item or set ID enters the network.
export type Network = number[][][];
export type Roster = {ids:string[]; count:number};

export function rosterCounts(rows:Roster[]) {
  const counts=new Map<string,number>();
  const pairs=new Map<string,Map<string,number>>();
  let total=0;
  for (const {ids,count} of rows) {
    const distinct=new Set(ids);
    total+=count;
    for (const id of distinct) {
      counts.set(id,(counts.get(id) ?? 0)+count);
      const peers=pairs.get(id) ?? new Map<string,number>();
      for (const peer of distinct) if (id!==peer) peers.set(peer,(peers.get(peer) ?? 0)+count);
      pairs.set(id,peers);
    }
  }
  return {total,counts,pairs};
}

export function features(stats:ReturnType<typeof rosterCounts>,context:string[],candidate:string) {
  const n=stats.counts.get(candidate) ?? 0;
  const peers=stats.pairs.get(candidate);
  let avg=0, max=0, min=1, cosine=0, strongest=0, coverage=0, evidence=0;
  for (const id of context) {
    const support=stats.counts.get(id) ?? 0;
    const overlap=peers?.get(id) ?? 0;
    const conditional=overlap/Math.max(1,support);
    const affinity=overlap/Math.sqrt(Math.max(1,n*support));
    avg+=conditional;
    max=Math.max(max,conditional);
    min=Math.min(min,conditional);
    cosine+=affinity;
    strongest=Math.max(strongest,affinity);
    coverage+=Number(overlap>0);
    evidence+=support/(support+5);
  }
  const size=Math.max(1,context.length);
  return [n/Math.max(1,stats.total),avg/size,max,min,cosine/size,strongest,coverage/size,evidence/size,size/10];
}

// Each row stores the bias last. The final logit is a ranking score, not odds.
export function forward(network:Network,input:number[]) {
  const layers=[input];
  for (const weights of network) {
    const prior=layers.at(-1)!;
    const hidden=layers.length<network.length;
    layers.push(weights.map(row=>{
      let sum=row[prior.length];
      for (let i=0;i<prior.length;i++) sum+=row[i]*prior[i];
      return hidden?Math.tanh(sum):sum;
    }));
  }
  return layers;
}

export function affinity(network:Network,stats:ReturnType<typeof rosterCounts>,context:string[],candidate:string) {
  return forward(network,features(stats,context,candidate)).at(-1)![0];
}

export function topRosters(decks:{unitIds:string[];finishes:number[]}[]) {
  return decks.flatMap(deck=>{
    const count=deck.finishes.slice(0,4).reduce((sum,n)=>sum+n,0);
    return count && deck.unitIds.length>=6 ? [{ids:[...new Set(deck.unitIds)],count}] : [];
  });
}
