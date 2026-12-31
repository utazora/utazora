# LLM Council

Three AIs answer one question, judge each other's answers without names, and one of them writes the final answer.

## Ask it yourself

1. Open **Workflows** and pick **LLM Council**.
2. Write your question and choose the three agents. Different AIs disagree more, and that is the point.
3. Press **Start**.

Everything happens in one thread, in three steps:

1. Each agent answers without seeing the others.
2. Each agent gets all the answers as Response A, B and C, its own among them, and ranks them. Only a complete ranking counts.
3. The room shows the average places and who wrote which answer. The first agent is the chair and writes the final answer.

That makes seven turns, and they count toward your plans and spending limits like any others. The agents can read the folder you choose, but they cannot change files or use the tools of the room. To ask something about the result, mention one of them in the council's room.

## Let an AI ask it

Open **Workflows** in the room where that AI works, pick **LLM Council**, and choose the AI under **Who asks the council**. Then tell it when to ask, for example: "When you are torn between two designs, ask the council and go on with its advice."

The AI then answers with `/council` and its question. The council works in a room of its own, with a new thread for each question. The final answer comes back into the first thread, and the AI goes on there. If the first room holds back messages between AIs for you to check, that also holds for this one.

To end the connection, open the same page and press **Disconnect**.

## When something goes wrong

- An agent that gives no answer takes no further part. With fewer than two answers the council stops. If the chair is the one missing, the next agent takes its place.
- **Stop all** ends the council. So does a restart of Utazora. What has been written stays in the thread, and the AI that asked waits until you mention it.
