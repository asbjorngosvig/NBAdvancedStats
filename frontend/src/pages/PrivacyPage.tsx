import type { ReactNode } from "react"
import { Page } from "../components/Page"

function Part({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel p-5 text-[15px] leading-relaxed [&_li+li]:mt-2 [&_ul]:mt-2 [&_ul]:list-disc [&_ul]:pl-5 [&_p]:mt-2"><h2 className="text-[18px]!">{title}</h2>{children}</section>
}

/** What is saved about visitors. Whoever changes what is saved must change it here too. */
export function PrivacyPage() {
  return (
    <Page title="Privacy" text="The site has no accounts, no cookies, no ads and nothing that follows you around.">
      <div className="mx-auto flex max-w-[760px] flex-col gap-4">
        <Part title="Saved in your browser">
          <ul>
            <li><strong>Light or dark</strong>, if you have pressed the button for it.</li>
            <li><strong>Your team</strong>, if you have chosen one, and whether you have closed the box that asks for it.</li>
            <li><strong>Pick a player</strong>: how often you agreed with our rating, and the last 1,000 pairs you have seen, so that they don't come again.</li>
          </ul>
          <p>This stays until you delete the data for this site in the settings of your browser. We never get the list. You can also remove your team by pressing the star on its page.</p>
        </Part>
        <Part title="Your answers in Pick a player">
          <p>When you pick a player, we count it, so that everyone can see how many picked each one. We only save the totals, and not who answered or when. That also means that we can't find your answer again and delete it. The totals are kept for good.</p>
          <p>So that nobody can vote many times, the server remembers your IP address and which pairs were answered from it. This is only kept in memory, for an hour at most.</p>
        </Part>
        <Part title="When you visit a page">
          <p>Your browser asks our server for pages and numbers, and for what you type in the search. As on every website, the server then sees your IP address and which browser you use. We keep no list of visits or searches.</p>
          <p>If something fails, for example because the site doesn't answer, the server writes down the error with your IP address, so that we can find out what went wrong. There is no fixed time for how long that stays. The log has a limited size, and old errors go away as new ones come.</p>
          <p>Your team is not sent. But the browser gets its logo from us, like all other pictures.</p>
        </Part>
        <Part title="Other sites">
          <p>Fonts, photos and logos come from our own server, and no other site hears about your visit. If you press a link to another site, such as X or Wikimedia Commons, that site can see that you came from here.</p>
        </Part>
        <Part title="If you write to us">
          <p>Then we get your e-mail address and what you wrote. The inbox is at Gmail, so Google has the e-mail too. We use it to answer you.</p>
        </Part>
      </div>
    </Page>
  )
}
