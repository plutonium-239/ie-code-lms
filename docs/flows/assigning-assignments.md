# This document defines how assignments are created and how assignments are assigned to users. 

While creating an assignment, the trainer or admin passes a content ID or a task ID and this is the unique identifier for an assignment. There can only be one assignment with a given content ID or task ID.

So on the `/assignment/assign` endpoint it is the responsibility of the backend to check whether an assignment with that content ID or task ID exists. If it doesn't exist, then the backend is supposed to throw an error and if it does exist, then it is supposed to assign the new trainees.