// The control: the same imports and the same kinds of elements as the forms, with
// no form defined. What a fixture counts beyond this is its own code plus the
// library types that code makes tsc resolve.
import { createForms, useForm } from "@lunarhue/forms-react";
import { plans } from "./options.js";

export { createForms, useForm };

export function App() {
  return (
    <form onSubmit={(event) => event.preventDefault()}>
      <label htmlFor="name">Name</label>
      <input id="name" type="text" value="" onChange={(event) => console.log(event.target.value)} />
      <input type="checkbox" checked={false} onChange={(event) => console.log(event.target.checked)} />
      <select value="free" onChange={(event) => console.log(event.target.value)}>
        {plans.map((option) => (
          <option key={option}>{option}</option>
        ))}
      </select>
      <button type="submit">Save</button>
    </form>
  );
}
