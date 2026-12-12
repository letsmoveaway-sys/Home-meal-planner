# Build the "Add Groceries" Shortcut

The app's **Send to Reminders** button opens this link:

```
shortcuts://run-shortcut?name=Add%20Groceries&input=text&text=<items, one per line>
```

That runs a Shortcut called **Add Groceries** and hands it the shopping list as text. The Shortcut splits the text into lines and adds each line to your **Shopping** list in Reminders. You build it once, in about two minutes.

## Before you start

- Make sure you have a Reminders list called **Shopping**. In Reminders, tap **Add List** if you don't.
- The Shortcuts app is built in to iOS. If you've deleted it, reinstall it from the App Store.

## Steps

1. Open **Shortcuts**, go to the **Shortcuts** tab and tap **+** (top right).
2. Tap the name at the top, choose **Rename** and call it exactly `Add Groceries` (capital A, capital G, one space). The name must match, because the app runs it by name.
3. Make it accept text:
   - Tap the **ⓘ** (info) button at the bottom and switch on **Show in Share Sheet**, then tap Done. A **Receive … input from Share Sheet** block appears at the top.
   - Tap the input types in that block, deselect everything except **Text**.
   - Tap **If there's no input** and choose **Get Clipboard**. This means you can also copy a list and run the Shortcut by hand.
4. Tap **Search Actions**, find **Split Text** and add it. It should read **Split Shortcut Input by New Lines**. If it says something else, tap the blue words to change them.
5. Search for **Repeat with Each** and add it. It should read **Repeat with each item in Split Text**.
6. Search for **Add New Reminder** and drag it *inside* the repeat block (between **Repeat** and **End Repeat**).
   - Tap the text placeholder and choose the magic variable **Repeat Item**.
   - Tap the list name and choose **Shopping**.
7. Tap **Done**.

Your Shortcut should look like this:

```
Receive Text input from Share Sheet
  If there's no input: Get Clipboard
Split Shortcut Input by New Lines
Repeat with each item in Split Text
    Add Repeat Item to Shopping
End Repeat
```

## First run

1. In the app, open **Shop** and tap **Send to Reminders**.
2. Safari asks to open Shortcuts. Tap **Open**.
3. The first time, Shortcuts asks for permission to access Reminders. Tap **Allow**. It may also ask once to allow the shortcut to run from Safari.
4. Open Reminders and check your Shopping list.

Items you've already ticked on the shopping list are not sent.

## If something goes wrong

- **"Shortcut not found"**: the name doesn't match exactly. Rename it to `Add Groceries`.
- **Everything arrives as one reminder**: the Split Text action is missing or isn't set to **New Lines**.
- **Nothing arrives**: check the Add New Reminder action is inside the repeat and uses **Repeat Item**, and that Shortcuts has Reminders access in **Settings › Apps › Shortcuts**.

## No Shortcut? Use Copy list

**Copy list** copies the list with one item per line. In Reminders, open your Shopping list, tap to add a new reminder and paste. Reminders turns each line into its own item.
