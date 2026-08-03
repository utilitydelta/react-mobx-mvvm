# Persona research: developers and React state management

Field research into what working React developers actually say about `useState`, `useEffect`, and the state library ecosystem. Quotes are verbatim with permalinks. Interpretation is quarantined to the personas section at the end so it cannot contaminate the evidence.

Gathered 2026-08-01 from Reddit (Arctic Shift archive API over r/reactjs, r/webdev, r/javascript) and YouTube (yt-dlp transcripts and comment sections). Thread and video IDs are listed at the bottom.

---

## Source reliability: read this before quoting anything

Three contamination problems run through this corpus, and ye'll want to steer around all three.

**1. The 2025-2026 "I ripped out Redux" genre is partly content marketing.** `r/reactjs` and `r/webdev` are now full of posts shaped like confessions that end in a blog link. The audience has noticed:

> "Why are you saying this? What's your goal? Show us the code where 2000 goes to 30. I think you're just zustand shill bot."
> CatolicQuotes, [r/webdev](https://reddit.com/r/webdev/comments/1s2bvdp/i_replaced_2000_lines_of_redux_with_30_lines_of/oc76p5k/) [observed]

In that same thread the OP admitted running the post through an LLM before posting. Treat any 2025+ post that links to a blog as promotional until proven otherwise. Comment testimony and older organic threads are the higher-signal material.

**2. Big tutorial channels have affiliate spam in the comments.** ByteGrad's 1.28M view useState video has bot comments shilling a hosting product sitting near the top by like count. Filter by whether the commenter describes their own behaviour.

**3. Everyone selling a fix has a horse in the race.** David Khourshid founded XState. The CascadiaJS speaker is pitching Signalium, her own library. A commenter caught the first one live:

> "I think one of things that should have been disclosed at the very beginning of David's talk is that he's a founder and a major promoter of XState, so he will take each and every opportunity to convince you that you need it in your project."
> @krzysiek.online, [YouTube](https://youtu.be/CFxA5GmDIbU) [observed]

The same tell applies to anyone advocating MobX + MVVM, including this repo.

---

## The one verified disaster: Cloudflare DDoSed itself with useEffect

12 September 2025. Cloudflare's dashboard and a large slice of its API went down for over an hour. Root cause: a React `useEffect` with an object in its dependency array. React saw a new object identity on every render, so the effect refired in a loop, hammering the internal Tenant Service that authorizes API requests until it fell over. Recovery made it worse before it got better; a patch at 18:58 UTC caused a second impact window.

This is the only incident in the corpus that is not an opinion. It is a published post-mortem from a company that employs very good engineers, and the bug is four lines of code that most React developers have written.

Sources: [The Register](https://www.theregister.com/2025/09/18/cloudflare_ddosed_itself/), [Cyber Security News](https://cybersecuritynews.com/cloudflare-api-outage/), [deep dive writeup](https://kuray.dev/blog/cybersecurity-quality-assurance/when-a-useeffect-hook-took-down-cloudflares-dashboard-a-deep-dive-into-the-september-12-outage-092025). Cloudflare's own post-mortem on their blog is the primary source and has not been pulled into this document yet.

It is also cited on stage at CascadiaJS 2025 at [3:01](https://youtu.be/wW1AX9yW0hk?t=181).

---

## Cluster A: "It is a skill issue" and the rebuttal that ends the argument

Every time someone complains, the community answers "skill issue, read the docs". The strongest exchange in the corpus is the rebuttal to that:

> "But only 2 hours of debugging saves you the 10 minutes of reading the docs"
> Reasonable_Engine105, 45 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1szsg4w/finally_realized_how_much_i_was_abusing_useeffect/oj5aadq/) [observed]

> "the problem with taking that stance is that competing tech doesn't have the same issues, yet still manages to maintain state. You are right up to a point, it is a skill issue in react, but it's also a skill that isn't needed at all elsewhere."
> Headpuncher, [r/reactjs](https://reddit.com/r/reactjs/comments/1szsg4w/finally_realized_how_much_i_was_abusing_useeffect/oj4acn8/) [observed]

The second quote reframes the whole argument: it concedes the skill-issue point and then makes it irrelevant.

Supporting:

> "I swear to god React is just an entire library of footguns and overly complicated workarounds to things that shouldn't even be issues in the first place."
> AaronBonBarron, 57 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1szsg4w/finally_realized_how_much_i_was_abusing_useeffect/oj3xwl9/) [observed]

> "When I see that they add new super important hooks with every release to fix flaws with the previous versions I feel the same. It is so difficult coming back to react compared to other frontend frameworks."
> Oraclefile, [r/reactjs](https://reddit.com/r/reactjs/comments/1szsg4w/finally_realized_how_much_i_was_abusing_useeffect/oj42xn2/) [observed]

---

## Cluster B: The public confession

There is a recurring post format on r/reactjs: a developer confessing to `useEffect` abuse. The same post has been reposted and reworded at least four times in the last year (ids `1szsg4w`, `1v2o69s`, `1rwwsbz`), which itself says the pain is evergreen.

> "for the longest time, my default reaction to ANY data change in my app was to immediately reach for a useEffect. If prop A changed, i had an effect to update state B. which naturally triggered another effect to fetch some data, which updated state C. My components basically ran like a fragile Rube Goldberg machine of dependency arrays, and i was constantly fighting infinite render loop warnings."
> OP, 240 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1szsg4w/finally_realized_how_much_i_was_abusing_useeffect/) [observed]

The only post in the corpus with hard numbers from a real production audit, and it doubles as an AI angle:

> "78 of them. went through each with the 'you might not need an effect' page open. 19 were state derived from props or other state. 14 were fetching on mount with a loading and error useState next to them. 8 were syncing props into state so a form could be edited. fine until the parent refetches and wipes what the user typed. that was the flicker. deleted 41 effects, 23 useState calls went with them. worst page went from 4 renders on mount to 1."
> OP, 111 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1v79mon/41_of_78_useeffects_in_our_app_shouldnt_exist/) [observed]

41 of 78. Self-reported, single app, unverified, but it is the only quantified claim anyone in the corpus makes.

---

## Cluster C: Redux trauma is generational, and it never healed

Redux maintainer Mark Erickson is one of the most patient people on the internet, and he cannot outrun the 2016 reputation. This is the most human material in the corpus.

> "I am traumatized by the early days of Redux. I heavily associate redux with overhead, boilerplate, and cruft. [...] I know RTK has essentially solved the problems of early Redux but at this point I have a solution that I know works, I don't want to have to relearn a new tool, and I am so biased against Redux that I don't want to touch it."
> Scorxcho, [r/reactjs](https://reddit.com/r/reactjs/comments/1izb4jv/i_dont_understand_all_the_redux_hate/mf35wpo/) [observed]

> "'Thunk' is the stupidest word ever and perhaps the single worst way to describe what it is. [...] every time I think of redux I get a visceral reaction to how much I fucking hate that needlessly opaque term."
> callius, 19 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1izb4jv/i_dont_understand_all_the_redux_hate/mf3imze/) [observed]

> "Redux was the biggest mistake people collectively made in react. I'll die on this hill."
> always_assume_anal, [r/reactjs](https://reddit.com/r/reactjs/comments/1s27ogl/i_ripped_redux_out_of_a_production_app_in_a/oc63wwj/) [observed]

Redux-saga is where the real horror lives. Nobody defends it:

> "Redux saga. Some of the most horrible code ever in one frontend."
> TheRealSeeThruHead, 49 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1shuyg4/whats_a_react_pattern_you_massused_then_realized/offrcyz/) [observed]

> "I just had to write a new saga for our infrastructure and it was a traumatizing experience"
> cattlecabal, [r/reactjs](https://reddit.com/r/reactjs/comments/1shuyg4/whats_a_react_pattern_you_massused_then_realized/ofghrd5/) [observed]

> "we had thunks and sagas used interchangeably it was a nightmare."
> InevitableView2975, [r/reactjs](https://reddit.com/r/reactjs/comments/1s27ogl/i_ripped_redux_out_of_a_production_app_in_a/oc6455l/) [observed]

**Fairness warning.** Mark Erickson (u/acemarke) shows up in every one of these threads, unpaid, correcting the record politely. In the "Redux is Poison" thread he was accused of being paid to shill and responded with a long, wounded, entirely reasonable post ([permalink](https://reddit.com/r/reactjs/comments/w1b9ef/redux_is_poison/igjidgg/)). The community closed ranks around him and shredded the OP. Any account of Redux hate that omits this is misreading the corpus: the anger is at 2016 Redux, not at the people maintaining it now.

---

## Cluster D: The unserved goal, stated over and over without a name for it

Nobody in this cluster uses the word MVVM or ViewModel. They are describing the hole where an application layer should be.

> "having a shitload of state and business logic in a massive context that fetches data, handles form validation, and returns errors produces absolutely catastrophic React code that is nearly impossible to make maintainable in normal business time constraints. Prop drilling has never hurt me like higher order components, ref abuse, bad useEffects, and monolithic contexts have."
> robby_arctor, 52 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1shuyg4/whats_a_react_pattern_you_massused_then_realized/offus2n/) [observed]

> "I've also used tanstack query and zustand on side projects and doing so seemed to encourage putting business logic inside components which seemed like the wrong direction."
> elconcho, [r/reactjs](https://reddit.com/r/reactjs/comments/1s27ogl/i_ripped_redux_out_of_a_production_app_in_a/oc6222p/) [observed]

> "Doesn't really matter what you use but in any larger codebase it's essential to properly separate data, networking and business logic from the UI. This 'receive data, dispatch events' model is what keeps codebases in order long term."
> yksvaan, [r/reactjs](https://reddit.com/r/reactjs/comments/1s27ogl/i_ripped_redux_out_of_a_production_app_in_a/oc65p0y/) [observed]

> "As soon as you add Context, Redux, Zustand, etc, you add a new data access pattern. This can be incredibly convenient, but it makes components less testable and more coupled. And it makes refactors harder: you can't just reconfigure components like legos, you have to be aware of this new access pattern."
> bennett-dev, [r/reactjs](https://reddit.com/r/reactjs/comments/1r99ked/ive_heard_just_use_zustand_a_hundred_times_nobody/o6buotn/) [observed]

> "Some legacy code I work with makes more sense than the new shit I work on. The level of abstraction I see these days is insane. Need to edit four files just to toggle something."
> GroundPepper, [r/reactjs](https://reddit.com/r/reactjs/comments/1shuyg4/whats_a_react_pattern_you_massused_then_realized/ofjqzqx/) [observed]

On YouTube, three people independently reinvent a ViewModel in a comment box:

> "OR just use a Parent component that loads and handles the effects... And your components become view panels with properties. The properties get set by the 'Loader' parent."
> @petersouthwell5971, 7 likes, [Web Dev Simplified](https://youtu.be/MFj_S0Nof90) [observed]

> "You shouldn't be exposing dispatch to your components, what you want is userForm custom hook that exports state and callbacks, keep the implementation details (like that you're using useReducer) hidden"
> @seethruhead7119, [Cosden Solutions](https://youtu.be/MO-w7Y4zRl0) [observed]

> "I thought on a way to remove some of those with OOP yesterday, together with functional components which will only use these classes together with custom hooks, like by using getter methods, cause most of times we have a state that depends on another, then, we need to update this state when the another one changes"
> @JoaoPaulo-ox6pr, [Web Dev Simplified](https://youtu.be/MFj_S0Nof90) [observed]

They are groping for a pattern they have no vocabulary for.

---

## Cluster E: The exit

A steady minority who have simply left React, or want to. Useful for tone, weak as evidence, since "just use Svelte" is not available to anyone with a job.

> "React state management is a hot steaming pile of trash. Classes hold state. Functions don't. Let's hack functions to make them appear as if they hold state! Great idea. Not."
> @pointer333, [Cosden Solutions](https://youtu.be/MO-w7Y4zRl0) [observed]

> "Just cause the lifecycle components were bad doesn't mean useEffect is good. Why should you keep your own dependencies? Can you possibly be better at that than a computer. At work that's all I see all day after we moved to react, issues with useEffect. It's complete trash."
> @krisnrg, [Theo](https://youtu.be/CFxA5GmDIbU) [observed]

> "There is a easy solution to this problem. I changed framework from React and it worked."
> @viktor8050, [Cosden Solutions](https://youtu.be/MO-w7Y4zRl0) [observed]

> "The easiest way to fix it is ... by not using React. Thanks for coming to my TEDx talk."
> @i3looi2, [Cosden Solutions](https://youtu.be/MO-w7Y4zRl0) [observed]

> "Class componets ware so much better the this useEffect nonsense that is not human readable at all. I'm realy sick of hipster developers intrudcing and forcing such changes."
> @goranovs, [Web Dev Simplified](https://youtu.be/MFj_S0Nof90) [observed]

> "Shit like this makes me so, so tired to web development."
> @juggles5474, [Web Dev Simplified](https://youtu.be/MFj_S0Nof90) [observed]

The blunt one, from a switching story in r/webdev:

> "Thus far the one and only project I've worked on with React caused the delivery time to slip by more than a year and ended up being cancelled due to said delays. This was with developers claiming they were experts with it."
> rjhancock, [r/webdev](https://reddit.com/r/webdev/comments/1ji9k4f/is_react_worth_the_extra_complexity/mjdpr68/) [observed]

Treat that last one as anecdote, not data. One person, no detail, and the same commenter also claims a 6 hour vanilla job took 8 weeks in React.

---

## Cluster F: LLMs have industrialised the bad pattern

The freshest angle in the corpus, and the one that connects directly to why this repo exists.

> "LLM's love to use useEffect for some reason, even when I tell it not to. It's so annoying."
> michaelfrieze, 118 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1szsg4w/finally_realized_how_much_i_was_abusing_useeffect/oj429mm/) [observed]

> "Think of the shittiest react code that you ever saw the dumbest dev in your company write. _That_ code was used to train all of the LLMs."
> Justin_Passing_7465, [r/reactjs](https://reddit.com/r/reactjs/comments/1szsg4w/finally_realized_how_much_i_was_abusing_useeffect/oj5tnqg/) [observed]

The feedback loop is closing. `useEffect` misuse was common enough that the React team wrote a whole docs page about it; that corpus trained the models; the models now generate the same pattern faster than humans can review it. The CascadiaJS speaker lands the same point at [22:22](https://youtu.be/wW1AX9yW0hk?t=1342):

> "if we're dealing with the mess in our core primitives, every line of code we add on top is going to amplify that mess. And that includes, by the way, every line of code written by AI"

Someone has built a linter for it: [eslint-plugin-react-you-might-not-need-an-effect](https://github.com/nickjvandyke/eslint-plugin-react-you-might-not-need-an-effect), surfaced independently in three separate threads. A framework escape hatch dangerous enough to need third-party static analysis.

---

## Workarounds: unserved goals stated in behaviour

Behaviour beats opinion. Each of these is somebody building a bad version of something the framework should have given them.

- **Rebuilding React Query by hand.** "Biggest one was reinventing much shittier versions of libraries like React Query once I noticed all of my api-related useEffect calls were not DRY." musical_bear, [permalink](https://reddit.com/r/reactjs/comments/1shuyg4/whats_a_react_pattern_you_massused_then_realized/offzs34/)
- **A hook to memoize the hook.** The opening act of the CascadiaJS talk is three escalating fixes to one performance bug, ending with a bespoke `useMemoizedCallback` hook that a teammate then forgets to use, reintroducing the bug. [0:00 to 3:00](https://youtu.be/wW1AX9yW0hk).
- **Pasting the React docs into the AI prompt every single time.** "I have you might not need an effect article pasted in my default prompt settings" kwietog. Another: "I have it in my AGENTS.md but it just ignores it most of the time. I often have to paste the URL in my prompts." michaelfrieze. [thread](https://reddit.com/r/reactjs/comments/1v79mon/41_of_78_useeffects_in_our_app_shouldnt_exist/)
- **Using `key` on a component to force a remount** because there is no clean way to reset derived form state. Such-Process5697, same thread.
- **60 input fields, each hand-wiring a completion-percentage flag.** "I have multiple 6 steps form and each one has around 10 inputs fields [...] in each handler of those around 60 form inputs, i updated step1CompletionStatus.firstName: true or false etc. And it is really slowing filling forms inputs." @icemaximum, [Cosden Solutions](https://youtu.be/MO-w7Y4zRl0)

---

## Library-by-library findings

1. **redux-saga.** Zero defenders in the corpus. Generators, string-keyed effects, and the "traumatizing" quote above. Largely abandoned, so the complaints are retrospective rather than live.
2. **React Context used as a state manager.** The most interesting case, because it is what people reach for _instead of_ a library, and the React docs quietly bless it. Mark Erickson's ["Why React Context is Not a State Management Tool"](https://blog.isquaredsoftware.com/2021/01/context-redux-differences/) is a Redux maintainer arguing against the pattern. Backed by the "context is not fine when you have 15 different slices of state and every update re-renders half your component tree" post, 214 points, [r/reactjs](https://reddit.com/r/reactjs/comments/1shuyg4/whats_a_react_pattern_you_massused_then_realized/).
3. **XState.** Well documented and well liked, with one recurring usability complaint: "it is incredibly hard to follow state transitions in xstate, because of everything is tied together with strings. You can't just simply jump with your IDE from one state to another." @maniaclizard, [Theo](https://youtu.be/CFxA5GmDIbU).
4. **Zustand.** Currently the community's default recommendation and largely uncriticised. The one substantive complaint in the corpus is not about the API but about what it fails to say: Zustand has no opinion about where business logic goes, so it goes in the component. That is elconcho's point in Cluster D.
5. **Recoil.** Meta archived the repository on 1 January 2025 ([facebookexperimental/Recoil](https://github.com/facebookexperimental/Recoil), and the [maintenance discussion thread](https://github.com/facebookexperimental/Recoil/discussions/2171) is a grim read). A state library from Facebook that thousands of teams adopted and then had scuttled under them. It still installs, it still works on React 18, and it has unresolved React 19 issues. The cleanest illustration of ecosystem churn risk in the corpus.

The complaint that outranked every individual library is **choice fatigue itself**. "React in 2025: decision paralysis is still the default", 175 points, 174 comments, [r/reactjs](https://reddit.com/r/reactjs/comments/1ib4kdp/react_in_2025_decision_paralysis_is_still_the/): "The Java world has Spring Boot. Python has Django. React? It's still the wild west."

---

## Related talks

- **"Escaping Reactivity Hell & Managing State in React"**, Kristen (CascadiaJS 2025), 23 min, [wW1AX9yW0hk](https://youtu.be/wW1AX9yW0hk). Names the problem "reactivity hell", opens with the memoize-the-memoizer story, cites Cloudflare, closes on AI amplifying bad primitives. She is pitching Signalium, her own library, so the framing is more reliable than the conclusion.
- **"Using useEffect Effectively"**, David Khourshid (React Advanced London 2022), [eFGeStq8dZo](https://youtu.be/eFGeStq8dZo). The canonical "goodbye useEffect" talk. Its comment section and Theo's reaction video carry more research signal than the talk itself, because they show the community fighting about it.
- **"MobX: The Quest For Immer Mutable State Management"**, Michel Weststrate, 53 min, [ta8QKmNRXZM](https://youtu.be/ta8QKmNRXZM). Not yet deep-read in this pass.

---

## Personas

Separate from the evidence above. These are reads, not observations.

Three behavioural clusters showed up consistently across the corpus.

**Primary: the person maintaining somebody else's React app.** Five to twelve years experience, did not choose the stack, cannot rewrite it. Their pain is not aesthetic, it is that a bug takes four files to trace and they cannot write a test that proves the fix. They are the elconcho, yksvaan, robby_arctor cluster. They are not shopping for a new library. They want a name for the layer they know is missing, and a way to test it.

**Secondary: the burnt-out senior who already suspects React is the problem.** Cluster E. Already convinced, already loud, and their conviction outruns their evidence. They validate the diagnosis but they do not test it.

**Secondary: the AI-assisted builder.** Newer, shipping fast with Claude Code or Cursor, watching the agent scatter `useEffect` through their codebase and unable to articulate why it feels wrong. Cluster F is theirs. This is the freshest segment in the corpus and the direct reason this repo exists: an architecture where every behaviour is a plain class an agent can test without a browser.

**Anti-persona: the tribal defender.** They dominate certain threads. See "What is the appeal of React?" ([1b4r8h8](https://reddit.com/r/reactjs/comments/1b4r8h8/what_is_the_appeal_of_react/)), where a critic got answers like "Someone is bad at react" and "Grow up kid" instead of arguments. Their presence skews any raw sentiment read of r/reactjs toward defensiveness, and it means critical posts get downvoted before they get answered. Discount thread scores accordingly.

What ties the three personas together: nobody in this corpus wants a state management library. They want to stop being afraid of their own codebase. Every workaround listed above is somebody building a private cage around a primitive they do not trust.

---

## Provenance

Reddit threads mined (r/reactjs unless noted): `szuyza`, `1shuyg4`, `1b4r8h8`, `w1b9ef`, `1r99ked`, `1izb4jv`, `1szsg4w`, `1s27ogl`, `1v79mon`, `1u5300z`, `1868pjm`, `1ib4kdp`, `1nq3f5k`, `1o69mx9` (r/webdev), `1s2bvdp` (r/webdev), `1ji9k4f` (r/webdev), `vpsuzt` (r/javascript). Discovery searches also covered `1cei4bb`, `16lycwr`, `1kavazl`, `1se4355`, `1pawcsq`, `1rm4crn`.

YouTube: transcripts for `wW1AX9yW0hk`, `eFGeStq8dZo`. Comment sections for `cDdGGthGA6M`, `-yIsQPp31L0`, `MFj_S0Nof90`, `MO-w7Y4zRl0`, `CFxA5GmDIbU`, `56_OUG-0wgI`, `xvPvkgKSFuY`.

Not yet done: GitHub code search for real open source repos containing a representative `useState` pile-up.
