# Optional model spending cap

The assistant card’s cap editor treats a server value of zero as unlimited. In that state it
shows “Set a spending cap” and “No limit”. Configured limits keep their amount and show the
server’s exhaustion notice when reached. Saving “No limit” sends zero through the existing
revision-checked write.

The existing launch switch controls whether the editor appears on the assistant card.
The renderer tests cover the unlimited label, configured-cap states and cap writes.
