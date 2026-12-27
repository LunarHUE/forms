import { createForm, FormProvider, handleSubmit } from "@lunarhue/forms-solid";
import { accountSettings } from "./form.js";
import { NotificationsSection, ProfilePreview, ProfileSection } from "./sections.js";

export function Example() {
  const form = createForm(accountSettings);
  return (
    <FormProvider form={form}>
      <form aria-label="Account settings" novalidate onSubmit={handleSubmit(form)}>
        <ProfileSection />
        <ProfilePreview />
        <NotificationsSection />
        <form.SaveBar />
      </form>
    </FormProvider>
  );
}
