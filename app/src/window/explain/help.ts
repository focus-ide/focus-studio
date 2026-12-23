// The format of board_explain's text, as the AIs get it when they call the tool without a text.
export const HELP = `board_explain draws an explanation from a short text. You give the meaning; it lays out, wraps, routes the arrows, puts the picture
on the Board and gives it back to you with warnings: look at it before you show it.

Before writing: 1. What one sentence should the person keep? It is the title. 2. What changes in it: place, time, owner, amount,
value? That chooses the form. 3. Show the state after each step with real values, not only the names of actions: a chain of equal
boxes explains nothing.

steps    things move between places (folders, processes, lists, owners)
lanes    several parties act in turn, a message travels, someone waits
stairs   the higher a number, the stronger the measure
compare  what you changed: the same scene before and after
time     how long each thing takes, what overlaps, who is late
table    values decide, or one of them is wrong; three and more conditions
flow     the subject really is choices and nothing moves

The first line is "form: the sentence". Then lines; what belongs to a line is indented under it. "note: ..." is a quiet line at the
bottom, "source: file" the place in the code; \`code\` and *bold* work in any text, // is a comment. Keywords are English, texts are in the
person's language. In every list (places, things, who) an item is a plain name or: id "Title" colour - then the lines use the short id.
Colours are only names (blue orange green purple cyan pink yellow red grey) and are optional. A wrong line is refused with its number.

--- steps
steps: A deploy never leaves the site without a working version
places: build "Build folder" | next "Slot B" | live "Live site"
things: old "v1" blue | new "v2" orange
before: live = old
step Build the new version
  put new build
bracket Any error here -> the live site is not touched
  step Copy it to the free slot
    note about a minute
    copy new build > next
  ask Does it answer?
    no -> stop Slot B is cleared, v1 stays
step Switch the address
  remove old live; move new next > live
done Visitors see v2

Lines, all on one level or inside a bracket: start, step, ask, bracket, done, stop. Under a step go its actions, several with ";":
move thing from > to, copy thing from > to, put thing place, remove thing place, clear place; and "note a quiet second line". The tool
keeps the state itself, draws it after every step, adds before and after, and refuses to move what is not there. Several places
before: "before: a = x, y; b = z". A column shows its things in the order of "things".
Under ask go its answers, each on its own line, in the person's language: "no -> stop ..." (the end, red), "no -> done ..." (the end,
green), "no -> step ..." (a side step, then the flow goes on), "no -> back to ..." (a loop in words); the way straight down needs no
line. "- item" lines under an answer make a list in its box.

--- lanes
lanes: The page gets its answer at once, the letter goes out on its own
who: Page | Server | Mail
Page > Server: sends the form
  shows {"email":"ann@site.com","plan":"pro"}
Server: saves the order, number 1042
Server > Mail: asks to send a letter
  or paid: Your order 1042 is ready
  or not paid: Order 1042 waits for payment
  waits mail is busy: tries again in a minute
  blocked address is wrong: no letter, the order is marked
Server > Page: "accepted"

Under a line: shows (the real text), or when: variant, waits when: what, blocked when: what, note. "wait Name: text" - a party stands still.

--- stairs
stairs: The fuller the disk, the less the program allows itself
scale: disk used
start: Works as usual
80%: Warning
  A yellow line in the header
95%: Saving only
  if still growing
  Previews are switched off
reset Space is freed -> everything is on again
exit Settings, "do not watch the disk": no steps at all

--- compare
compare: One request instead of a hundred
Page opens
  list of orders
  ~ a request for each order => one request with all numbers
  - 100 answers of 2 KB
  + 1 answer of 40 KB

"-" gone, "+" new, "~ old => new", no mark: the same. Keep some unmarked lines around the change.

--- table
table: Van B goes: it is the cheapest
cols: van | km to go | + wrong way | + boxes inside | = price
A blue | 6 | 0 | 0 | 6
win B green | 3 | 0 | 2 | 5
  goes from the second street

"win" marks the row that is chosen; "5 != 6" marks a wrong value (it is 5, should be 6).

--- time
time: The outline is ready within its frame, the blur was three frames late
scale: ms
rows: old "Before" red | new "Now" green
old 0-45: blurs every pixel
old 45-90 waits: not more often than once in 90 ms
  note the cards have already moved on
old 90-135: blurs again
new every 17 for 1: the outline
line 17: the frame is due

After a row's name: "0-45", "45-" (goes on to the end), "17" (one moment), "every 17 for 1"; then waits (nothing is done) or blocked (it
failed) if so. Rows overlap in time freely. "line 17: ..." crosses all rows. The axis fits by itself; "scale: ms 0-200" sets it. Clock
times work too: "10:05-10:20", then without a unit. Lengths are written by the tool.

--- flow
Like steps without places and things.

To change a picture: board_explain(id) gives its text, board_explain(id, text) draws it anew in the same place.`;
